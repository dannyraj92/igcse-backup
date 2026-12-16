const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createStorageGate } = require("./storage-gate");
const {
  schemaForRequest, requireValid, normaliseTuitionFormats, annualPrice,
  defaultMaterialSubjects, findMaterialSubject, materialYears, materialStageForYear,
  normaliseMaterialSubjectGroup, normaliseMaterialPublication, materialSubjectEnabled,
} = require("./site-validation");
const { validEmail, validPhone } = require("./application-validation");
const { createStripePayments, applySubscription, subscriptionIsOngoing } = require("./stripe-payments");
const { savePaidInvoice, accountInvoices, invoiceSummary } = require("./invoices");
const {
  chapterSettings, ownsChapter, pendingChapterOrder, chapterAccount, chapterCart,
  createChapterOrder, applyChapterSession, applyChapterRefund,
} = require("./chapter-purchases");
const {
  ensureTeacherCodes, saveTeacherFee, savePackage, recordSale, voidSale,
  commissionReport, reportCsv, commissionData,
} = require("./commissions");
const {
  validatePdfUpload, pdfPageCount, renderPdfPage, privatePdfPath, SAMPLE_PAGE_LIMIT, SAMPLE_PREVIEW_POLICY,
} = require("./pdf-service");
const { loadEnvFile } = require("./config");
const { createGoogleAuth } = require("./google-auth");
const {
  normaliseApplication, validatePhoto, validateResume,
  saveApplicationFiles, privateApplicationFile, YEARS,
} = require("./tutor-applications");
const {
  createMailer, applicationEmails, createOutboxWorker, mailSummary, validAddress,
} = require("./email-service");

const root = __dirname;
const {
  defaultMaintenance, maintenanceSettings, maintenanceExpired, publicMaintenance, maintenancePage,
} = require("./maintenance");
const { defaultWebsitePages, normaliseWebsitePage, publicWebsitePages } = require("./website-pages");
const { createEnquiryReplySender } = require("./enquiry-replies");
const { defaultSignupEmailTemplate } = require("./signup-email");
const {
  createEmailVerification, needsEmailVerification, cancelVerificationJobs,
} = require("./email-verification");
const { createPasswordRecovery, cancelPasswordResetJobs } = require("./password-recovery");
const {
  accountStatus, beginAccountClosure, finishAccountClosure, reactivateAccount,
  dueCustomerDeletions, purgeCustomer,
} = require("./account-lifecycle");

if (process.env.NODE_ENV !== "test") loadEnvFile();

const defaultDbPath = path.join(root, "data", "staging-db.json");
const defaultStoragePath = path.join(root, "storage", "materials");
const publicFiles = new Set([
  "index.html", "styles.css", "app.js", "pdf-viewer.js", "application-validation.js", "site-validation.js", "google-signin.js",
  "maintenance.css", "maintenance-page.js",
  "assets/igcse-logo.png", "assets/favicon.png", "favicon.ico",
]);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function passwordRecord(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function defaultHomepage() {
  return {
    headline: "Learning resources for Years 7–11.",
    intro: "Worksheets, revision notes, original trial papers and tuition support—all organised in one focused library.",
    bookCoverText: "IGCSE\nLIBRARY",
    subjectsHeading: "Start with a subject",
    subjectsIntro: "Notes, practice, assessments and worked answers in one place.",
  };
}

function publicTuitionFormats(database) {
  try { return normaliseTuitionFormats(database.tuitionTextFormats ?? {}); }
  catch { return {}; }
}

function defaultSubjects() {
  return [
    { id: "mathematics", name: "Mathematics", symbol: "x²", description: "Core skills through IGCSE exam practice" },
    { id: "additional-mathematics", name: "Additional Mathematics", symbol: "∫", description: "Functions, calculus, vectors and more" },
    { id: "physics", name: "Physics", symbol: "λ", description: "Clear explanations and exam-style questions" },
    { id: "science", name: "Science", symbol: "H₂O", description: "Biology, chemistry and practical skills" },
  ].map((subject) => ({ ...subject, status: "available", published: true }));
}

function syncMaterialSubjects(database) {
  let changed = false;
  if (!Array.isArray(database.materialSubjects)) {
    database.materialSubjects = defaultMaterialSubjects();
    changed = true;
  }
  // Keep older/custom subject names available to the owner, but disabled initially.
  const names = [
    ...database.subjects.map((subject) => subject.name),
    ...database.resources.map((resource) => resource.subject),
  ];
  for (const raw of names) {
    if (typeof raw !== "string" || !raw.trim() || raw.trim().length > 80 ||
        /[\x00-\x1f\x7f]/.test(raw) || findMaterialSubject(database.materialSubjects, raw)) continue;
    database.materialSubjects.push({
      id: `material-subject_${crypto.randomUUID()}`, name: raw.trim(), code: "",
      enabled: { KS3: false, KS4: false },
    });
    changed = true;
  }
  // Carry saved stage choices into each year once; never reset saved year choices.
  for (const subject of database.materialSubjects) {
    if (!subject.enabledYears || typeof subject.enabledYears !== "object" || Array.isArray(subject.enabledYears)) {
      subject.enabledYears = {};
      changed = true;
    }
    for (const year of materialYears()) {
      if (typeof subject.enabledYears[year] !== "boolean") {
        subject.enabledYears[year] = subject.enabled?.[materialStageForYear(year)] === true;
        changed = true;
      }
    }
  }
  return changed;
}

function createDefaultDatabase({ production = false, env = process.env } = {}) {
  const seedError = (message) => Object.assign(new Error(message),
    production ? { code: "STORAGE_CONFIGURATION" } : {});
  const seedSetting = (key) => {
    if (!env[key]) throw seedError(`Set ${key} in your private .env before creating ${production ? "the administrator account" : "staging accounts"}.`);
    return env[key];
  };
  const adminPassword = seedSetting(production ? "ADMIN_PASSWORD" : "STAGING_ADMIN_PASSWORD");
  const customerPassword = production ? null : seedSetting("STAGING_CUSTOMER_PASSWORD");
  const adminEmail = seedSetting(production ? "ADMIN_EMAIL" : "STAGING_ADMIN_EMAIL").trim().toLowerCase();
  const customerEmail = production ? null : seedSetting("STAGING_CUSTOMER_EMAIL").trim().toLowerCase();
  if (!(production ? [adminEmail] : [adminEmail, customerEmail]).every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      adminEmail === customerEmail) {
    throw seedError(production ? "Set a valid ADMIN_EMAIL in your private settings." : "Set two different, valid staging email addresses in your private .env.");
  }
  if (production && (adminPassword.length < 15 || adminPassword.length > 128)) {
    throw seedError("Use an ADMIN_PASSWORD between 15 and 128 characters.");
  }
  const adminCredentials = passwordRecord(adminPassword);
  const customerCredentials = production ? {} : passwordRecord(customerPassword);

  const database = {
    version: 6,
    maintenance: defaultMaintenance(),
    signupEmailTemplate: defaultSignupEmailTemplate(),
    signupEmailTests: [],
    subscriptionsEnabled: false,
    annualDiscountPercent: 10,
    homepage: defaultHomepage(),
    websitePages: defaultWebsitePages(),
    subjects: defaultSubjects(),
    materialSubjects: defaultMaterialSubjects(),
    tutors: [],
    mailOutbox: [],
    users: [
      {
        id: "usr_admin",
        name: "Library Owner",
        email: adminEmail,
        role: "admin",
        ...adminCredentials,
        createdAt: new Date().toISOString(),
      },
      {
        id: "usr_parent",
        name: "Amina Rahman",
        email: customerEmail,
        role: "customer",
        ...customerCredentials,
        stripeCustomerId: null,
        createdAt: new Date().toISOString(),
      },
    ],
    plans: [
      {
        id: "ks3",
        name: "KS3 Library",
        years: "Years 7–9",
        monthly: 100,
        annual: 1080,
        featured: false,
        published: true,
        features: ["All KS3 subjects", "Practice and revision", "Answers included", "New materials monthly"],
      },
      {
        id: "ks4",
        name: "KS4 IGCSE",
        years: "Years 10–11",
        monthly: 130,
        annual: 1404,
        featured: true,
        published: true,
        features: ["All KS4 subjects", "Exam preparation", "Mark schemes included", "Year 11 Trial Papers"],
      },
      {
        id: "complete",
        name: "Complete Library",
        years: "Years 7–11",
        monthly: 180,
        annual: 1944,
        featured: false,
        published: true,
        features: ["Every year group", "All subjects and resources", "Trial Papers", "Best for families"],
      },
    ],
    resources: [
      {
        id: 1,
        title: "Fractions and percentages practice",
        stage: "KS3",
        year: "Year 7",
        subject: "Mathematics",
        type: "Practice",
        topic: "Number",
        answers: true,
        published: true,
        description: "Guided examples and mixed practice for core number skills.",
      },
      {
        id: 2,
        title: "Algebra foundations workbook",
        stage: "KS3",
        year: "Year 8",
        subject: "Mathematics",
        type: "Workbook",
        topic: "Algebra",
        answers: true,
        published: true,
        description: "Build confidence with expressions, equations and graphs.",
      },
      {
        id: 3,
        title: "Forces and motion revision",
        stage: "KS3",
        year: "Year 9",
        subject: "Physics",
        type: "Revision",
        topic: "Mechanics",
        answers: true,
        published: true,
        description: "Concise notes, diagrams and exam-style questions.",
      },
      {
        id: 4,
        title: "IGCSE functions and graphs",
        stage: "KS4",
        year: "Year 10",
        subject: "Additional Mathematics",
        type: "Workbook",
        topic: "Functions",
        answers: true,
        published: true,
        description: "Worked examples and progressive exercises for IGCSE students.",
      },
      {
        id: 5,
        title: "Electricity topic assessment",
        stage: "KS4",
        year: "Year 10",
        subject: "Physics",
        type: "Assessment",
        topic: "Electricity",
        answers: true,
        published: true,
        description: "A timed topic test with full mark scheme.",
      },
      {
        id: 6,
        title: "Coordinated Science practical skills",
        stage: "KS4",
        year: "Year 11",
        subject: "Science",
        type: "Revision",
        topic: "Practical skills",
        answers: true,
        published: true,
        description: "Planning, observations, variables and evaluation practice.",
      },
      {
        id: 7,
        title: "Mathematics 0580 Trial Paper 2",
        stage: "KS4",
        year: "Year 11",
        subject: "Mathematics",
        type: "Trial Paper",
        topic: "Full syllabus",
        answers: true,
        published: true,
        code: "0580",
        session: "May/June 2027",
        paper: "Paper 2 · Set 1",
        calculator: "Non-calculator",
        description: "Original IGCSE Library trial paper with a complete mark scheme.",
      },
      {
        id: 8,
        title: "Additional Mathematics 0606 Trial Paper 1",
        stage: "KS4",
        year: "Year 11",
        subject: "Additional Mathematics",
        type: "Trial Paper",
        topic: "Full syllabus",
        answers: true,
        published: true,
        code: "0606",
        session: "May/June 2027",
        paper: "Paper 1 · Set 1",
        calculator: "Calculator",
        description: "Original full-length paper with worked solutions.",
      },
      {
        id: 9,
        title: "Physics 0625 Trial Paper 4",
        stage: "KS4",
        year: "Year 11",
        subject: "Physics",
        type: "Trial Paper",
        topic: "Extended theory",
        answers: true,
        published: true,
        code: "0625",
        session: "May/June 2027",
        paper: "Paper 4 · Set 2",
        calculator: "Calculator",
        description: "Extended theory paper with mark scheme and examiner notes.",
      },
    ],
    enquiries: [
      {
        id: "enq_1",
        name: "Nur Aisyah",
        email: "aisyah@example.com",
        phone: "",
        year: "Year 11",
        subject: "Additional Mathematics",
        time: "Weekday evenings",
        notes: "",
        status: "new",
        createdAt: new Date().toISOString(),
      },
      {
        id: "enq_2",
        name: "Mark Lee",
        email: "mark@example.com",
        phone: "",
        year: "Year 9",
        subject: "Physics",
        time: "Saturday morning",
        notes: "",
        status: "contacted",
        createdAt: new Date().toISOString(),
      },
    ],
    subscriptions: [],
    checkoutAttempts: [],
    invoices: [],
    webhookEvents: [],
    activity: [
      {
        id: crypto.randomUUID(),
        type: "system",
        message: "Functional staging data created",
        detail: "Admin, catalogue and customer records are ready.",
        createdAt: new Date().toISOString(),
      },
    ],
  };
  if (production) {
    database.users = [database.users[0]];
    database.users[0].name = "Administrator";
    database.resources = [];
    database.enquiries = [];
    database.activity = [{ id: crypto.randomUUID(), type: "system", message: "Website data created",
      detail: "Administrator and default website settings are ready.", createdAt: new Date().toISOString() }];
  }
  return database;
}

function createProductionDatabase(env = process.env) {
  return createDefaultDatabase({ production: true, env });
}

function createStore(dbPath = defaultDbPath, storagePath = defaultStoragePath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(storagePath, { recursive: true });
  if (!fs.existsSync(dbPath)) {
    const seed = createDefaultDatabase();
    fs.writeFileSync(dbPath, `${JSON.stringify(seed, null, 2)}\n`, { mode: 0o600 });
  }

  function read() {
    return JSON.parse(fs.readFileSync(dbPath, "utf8"));
  }

  function write(database) {
    const temporary = `${dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(database, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temporary, dbPath);
  }

  function update(mutator) {
    const database = read();
    const result = mutator(database);
    write(database);
    return result;
  }

  const database = read();
  if (normaliseDatabase(database)) write(database);

  return { read, update, storagePath };
}

function normaliseDatabase(database) {
  let migrated = false;
  if (!database.maintenance) {
    database.maintenance = defaultMaintenance();
    migrated = true;
  }
  if (!database.websitePages || typeof database.websitePages !== "object" || Array.isArray(database.websitePages)) {
    database.websitePages = {};
    migrated = true;
  }
  for (const [key, value] of Object.entries(defaultWebsitePages(database.subscriptionsEnabled === true))) {
    if (!Object.hasOwn(database.websitePages, key)) {
      database.websitePages[key] = value;
      migrated = true;
    }
  }
  if (!database.homepage) {
    database.homepage = defaultHomepage();
    migrated = true;
  } else {
    for (const [key, value] of Object.entries(defaultHomepage())) {
      if (!(key in database.homepage)) {
        database.homepage[key] = value;
        migrated = true;
      }
    }
  }
  if (!Array.isArray(database.subjects)) {
    database.subjects = defaultSubjects();
    migrated = true;
  }
  if (syncMaterialSubjects(database)) migrated = true;
  if (!Array.isArray(database.tutors)) {
    database.tutors = [];
    migrated = true;
  }
  if ("tutorPage" in database) {
    delete database.tutorPage;
    migrated = true;
  }
  for (const tutor of database.tutors) {
    for (const field of ["bio", "photo", "published", ...(database.version < 6 ? ["qualifications", "experience"] : [])]) {
      if (field in tutor) {
        delete tutor[field];
        migrated = true;
      }
    }
  }
  const legacyIntro = "Worksheets, revision notes, original trial papers and experienced tutors—all organised in one focused library.";
  if (database.homepage.intro === legacyIntro) {
    database.homepage.intro = defaultHomepage().intro;
    migrated = true;
  }
  for (const enquiry of database.enquiries) {
    if (database.version < 3 && ["", "amira", "daniel", "sara"].includes(enquiry.tutor)) {
      delete enquiry.tutor;
      migrated = true;
    }
  }
  if (!Array.isArray(database.mailOutbox)) {
    database.mailOutbox = [];
    migrated = true;
  }
  if (!database.signupEmailTemplate) {
    database.signupEmailTemplate = defaultSignupEmailTemplate();
    migrated = true;
  }
  if (!Array.isArray(database.signupEmailTests)) {
    database.signupEmailTests = [];
    migrated = true;
  }
  if (!Array.isArray(database.invoices)) {
    database.invoices = [];
    migrated = true;
  }
  if (!Array.isArray(database.checkoutAttempts)) {
    database.checkoutAttempts = [];
    migrated = true;
  }
  if (!Array.isArray(database.chapterOrders)) {
    database.chapterOrders = [];
    migrated = true;
  }
  if (typeof database.subscriptionsEnabled !== "boolean") {
    database.subscriptionsEnabled = false;
    migrated = true;
  }
  for (const key of ["commissionTeachers", "commissionPackages", "commissionSales"]) {
    if (!Array.isArray(database[key])) {
      database[key] = [];
      migrated = true;
    }
  }
  if (ensureTeacherCodes(database)) migrated = true;
  if (!Object.hasOwn(database, "annualDiscountPercent")) {
    database.annualDiscountPercent = 10;
    migrated = true;
  }
  for (const plan of database.plans) {
    const annual = annualPrice(plan.monthly, database.annualDiscountPercent);
    if (plan.annual !== annual) {
      plan.annual = annual;
      migrated = true;
    }
  }
  if (database.version < 6) {
    database.version = 6;
    migrated = true;
  }
  return migrated;

}

function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    stripeCustomerId: user.stripeCustomerId || null,
    dateOfBirth: user.dateOfBirth || "",
    address: user.address || "",
    mobileNumber: user.mobileNumber || "",
    photoUrl: user.role === "customer" && user.profilePhoto?.type === "image/png" &&
      /^[a-f0-9-]{36}\.png$/.test(user.profilePhoto.storedFile)
      ? `/api/account/photo?v=${user.profilePhoto.storedFile.slice(0, -4)}` : "",
    hasPassword: Boolean(user.salt && user.hash),
    googleLinked: Boolean(user.googleSubject),
    googleEmail: user.googleEmail || "",
    emailVerified: Boolean(user.emailVerifiedAt),
    emailVerificationRequired: needsEmailVerification(user),
    ...(user.role === "customer" ? {
      accountStatus: accountStatus(user),
      deactivatedAt: user.deactivatedAt || null,
      deletionRequestedAt: user.deletionRequestedAt || null,
      deleteAfter: user.deleteAfter || null,
      billingCancellationPending: user.billingCancellationPending === true,
    } : {}),
  };
}

function normalisePrivateDetails(body) {
  const dateOfBirth = optionalContentText(body.dateOfBirth, "a date of birth", 10);
  if (dateOfBirth) {
    const parsed = new Date(`${dateOfBirth}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) ||
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== dateOfBirth ||
        dateOfBirth > new Date().toISOString().slice(0, 10) ||
        Number(dateOfBirth.slice(0, 4)) < 1900) {
      throw Object.assign(new Error("Enter a valid date of birth that is not in the future."), { statusCode: 400 });
    }
  }
  const mobileNumber = optionalContentText(body.mobileNumber, "a mobile number", 30);
  if (mobileNumber && !validPhone(mobileNumber)) {
    throw Object.assign(new Error("Enter a phone number with 7–15 digits. Use + only at the start."), { statusCode: 400, field: "mobileNumber" });
  }
  return {
    dateOfBirth,
    address: optionalContentText(body.address, "an address", 500),
    mobileNumber,
  };
}

function comparePassword(password, user) {
  if (!password || !user?.salt || !user?.hash) return false;
  const actual = crypto.scryptSync(password, user.salt, 64);
  const expected = Buffer.from(user.hash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function cleanText(value, maximum = 500) {
  return String(value ?? "").trim().slice(0, maximum);
}

function cleanEmail(value) {
  return cleanText(value, 254).toLowerCase();
}

function cleanId(value) {
  return cleanText(value, 80).replace(/[^a-zA-Z0-9_-]/g, "");
}

function requiredContentText(value, label, maximum) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw Object.assign(new Error(`Enter ${label} using 1–${maximum} characters.`), {
      statusCode: 400,
    });
  }
  return value.trim();
}

function normaliseBookCoverText(value) {
  const text = requiredContentText(value, "book cover text", 40).replace(/\r\n?/g, "\n");
  if (text.split("\n").length > 2) {
    throw Object.assign(new Error("Use up to two lines for the book cover text."), {
      statusCode: 400,
    });
  }
  return text;
}

function normaliseSubject(body, id) {
  requireValid("subject", body);
  if (!["available", "coming-soon"].includes(body.status)) {
    throw Object.assign(new Error("Choose Available now or Coming soon."), { statusCode: 400 });
  }
  if (typeof body.published !== "boolean") {
    throw Object.assign(new Error("Choose whether to show the subject on the homepage."), {
      statusCode: 400,
    });
  }
  return {
    id,
    name: requiredContentText(body.name, "a subject name", 80),
    symbol: requiredContentText(body.symbol, "an icon or symbol", 12),
    description: requiredContentText(body.description, "a subject description", 240),
    status: body.status,
    published: body.published,
  };
}

function ensureUniqueSubject(database, subject) {
  if (database.subjects.some((item) =>
    item.id !== subject.id && item.name.toLowerCase() === subject.name.toLowerCase(),
  )) {
    throw Object.assign(new Error("A subject already uses this name."), { statusCode: 409 });
  }
}

function optionalContentText(value, label, maximum) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.trim().length > maximum) {
    throw Object.assign(new Error(`Keep ${label} within ${maximum} characters.`), {
      statusCode: 400,
    });
  }
  return value.trim();
}

function normaliseTutor(body, id) {
  requireValid("tutor", body);
  if (
    !Array.isArray(body.subjects) || body.subjects.length > 20 ||
    body.subjects.some((subject) => typeof subject !== "string" ||
      !subject.trim() || subject.trim().length > 80)
  ) {
    throw Object.assign(new Error("Enter up to 20 subjects, each within 80 characters."), {
      statusCode: 400,
    });
  }
  const name = requiredContentText(body.name, "a tutor name", 100);
  const words = name.split(/\s+/);
  const initials = optionalContentText(body.initials, "initials", 6) ||
    `${words[0][0]}${words.length > 1 ? words.at(-1)[0] : ""}`.toUpperCase();
  const email = optionalContentText(body.email, "an email", 254).toLowerCase();
  if (email && !validEmail(email)) {
    throw Object.assign(new Error("Enter a valid tutor email address."), { statusCode: 400 });
  }
  return {
    id,
    name,
    initials,
    role: requiredContentText(body.role, "a role or title", 100),
    subjects: [...new Set(body.subjects.map((subject) => subject.trim()))],
    email,
    qualifications: optionalContentText(body.qualifications, "qualifications", 5000),
    experience: optionalContentText(body.experience, "teaching experience", 5000),
    tuitionPublished: body.tuitionPublished === true,
    yearGroups: body.yearGroups === undefined ? [] : (() => {
      if (!Array.isArray(body.yearGroups) || body.yearGroups.length > YEARS.length ||
          body.yearGroups.some((year) => !YEARS.includes(year)) ||
          new Set(body.yearGroups).size !== body.yearGroups.length) {
        throw Object.assign(new Error("Choose from Year 7 to Year 11."), { statusCode: 400 });
      }
      return YEARS.filter((year) => body.yearGroups.includes(year));
    })(),
    ...normalisePrivateDetails(body),
  };
}

function tuitionProfileIsPublished(tutor) {
  return tutor.tuitionPublished === true &&
    (!tutor.applicationId || tutor.applicationStatus === "approved");
}

function publicTuitionProfile(tutor) {
  return {
    id: tutor.id, name: tutor.name, initials: tutor.initials, role: tutor.role,
    subjects: tutor.subjects || [], yearGroups: tutor.yearGroups || [],
    qualifications: tutor.qualifications || "", experience: tutor.experience || "",
    photoUrl: tutor.profilePhoto?.type === "image/png" && /^[a-f0-9-]{36}\.png$/.test(tutor.profilePhoto.storedFile)
      ? `/api/tutors/${encodeURIComponent(tutor.id)}/photo` : "",
  };
}

function validateTuitionPublication(tutor) {
  if (!tutor.tuitionPublished) return;
  if (tutor.applicationId && tutor.applicationStatus !== "approved") {
    throw Object.assign(new Error("Approve this application before showing its tuition profile."), { statusCode: 409 });
  }
  if (!tutor.subjects.length) {
    throw Object.assign(new Error("Add at least one subject before showing this tuition profile."), { statusCode: 400, field: "subjects" });
  }
}

function publicSubscription(subscription) {
  if (!subscription) return null;
  return {
    id: subscription.id,
    planId: subscription.planId,
    billing: subscription.billing,
    status: subscription.status,
    provider: subscription.provider,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
  };
}

function publicResource(resource) {
  const {
    content,
    storedFile,
    fileName,
    createdBy,
    ...catalogueFields
  } = resource;
  return { ...catalogueFields, hasPdf: Boolean(storedFile) };
}

function activeSubscription(database, userId) {
  return (
    database.subscriptions.find(
      (subscription) =>
        subscription.userId === userId &&
        ["active", "trialing", "past_due"].includes(subscription.status) &&
        new Date(subscription.currentPeriodEnd).getTime() > Date.now(),
    ) || null
  );
}

function accountSubscription(database, userId) {
  return ongoingStripeSubscription(database, userId) || activeSubscription(database, userId) ||
    database.subscriptions
      .filter((subscription) => subscription.userId === userId)
      .sort((a, b) => new Date(b.currentPeriodEnd) - new Date(a.currentPeriodEnd))[0] ||
    null;
}

function ongoingStripeSubscription(database, userId) {
  return database.subscriptions.find((item) =>
    item.userId === userId && item.provider === "stripe" && subscriptionIsOngoing(item.status)) || null;
}

function pendingCheckout(database, userId) {
  return database.checkoutAttempts.find((item) =>
    item.userId === userId && ["creating", "open", "complete"].includes(item.status)) || null;
}

function publicCheckout(database, userId) {
  if (ongoingStripeSubscription(database, userId) || activeSubscription(database, userId)) return null;
  const checkout = pendingCheckout(database, userId);
  if (!checkout) return null;
  const plan = database.plans.find((item) => item.id === checkout.planId);
  const changed = plan && checkout.plan?.[checkout.billing] !== undefined &&
    checkout.plan[checkout.billing] !== plan[checkout.billing];
  return { planId: checkout.planId, billing: checkout.billing, status: checkout.status,
    ...(changed ? { priceChanged: true, quotedPrice: checkout.plan[checkout.billing] } : {}) };
}

function addActivity(database, type, message, detail = "") {
  database.activity.unshift({
    id: crypto.randomUUID(),
    type,
    message,
    detail,
    createdAt: new Date().toISOString(),
  });
  database.activity = database.activity.slice(0, 80);
}

function nextBillingDate(billing) {
  const date = new Date();
  if (billing === "annual") date.setUTCFullYear(date.getUTCFullYear() + 1);
  else date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString();
}

function parseCookie(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => {
        const index = value.indexOf("=");
        return [decodeURIComponent(value.slice(0, index)), decodeURIComponent(value.slice(index + 1))];
      }),
  );
}

function json(response, status, body, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function readBody(request, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let exceeded = false;
    request.on("data", (chunk) => {
      if (exceeded) return;
      size += chunk.length;
      if (size > limit) {
        exceeded = true;
        chunks.length = 0;
        reject(Object.assign(new Error("Request is too large."), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (!exceeded) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", reject);
  });
}

async function readJson(request, limit) {
  const raw = await readBody(request, limit);
  let body;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    throw Object.assign(new Error("The request contains invalid JSON."), { statusCode: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Enter the form details as a JSON object."), { statusCode: 400 });
  }
  const validation = schemaForRequest(request.url.split("?")[0], request.method);
  if (validation) requireValid(validation.schema, body, { partial: validation.partial });
  return body;
}

function normaliseResource(body, id) {
  requireValid("material", body);
  return {
    id,
    title: cleanText(body.title, 140),
    stage: body.stage,
    year: cleanText(body.year, 20),
    subject: cleanText(body.subject, 80),
    type: cleanText(body.type, 50),
    topic: cleanText(body.topic, 100),
    answers: Boolean(body.answers),
    published: Boolean(body.published),
    description: cleanText(body.description, 800),
    content: cleanText(body.content, 8000),
    code: cleanText(body.code, 20),
    session: cleanText(body.session, 50),
    paper: cleanText(body.paper, 50),
    calculator: cleanText(body.calculator, 30),
    fileName: cleanText(body.fileName, 180),
    storedFile: cleanText(body.storedFile, 220),
  };
}

function validateResource(resource) {
  if (
    !resource.title ||
    !resource.year ||
    !resource.subject ||
    !resource.type ||
    !resource.topic ||
    !resource.description
  ) {
    throw Object.assign(new Error("Complete all required material details."), {
      statusCode: 400,
    });
  }
}

function saveMaterialFile(storagePath, resource, body, upload) {
  if (!upload) return;
  const fileName = `${resource.id}-${Date.now()}-${crypto.randomUUID()}.pdf`;
  fs.writeFileSync(path.join(storagePath, fileName), upload.bytes, { mode: 0o600 });
  resource.storedFile = fileName;
  resource.fileName = cleanText(body.fileName || "material.pdf", 180);
  resource.pageCount = upload.pageCount;
}

function createAppServer(options = {}) {
  const env = options.env || process.env;
  const production = !env.NODE_ENV || env.NODE_ENV === "production";
  // Production storage is opened by the runtime after its private-path checks.
  // Never silently create a local demo database when that setup is missing.
  if (production && !options.store) {
    throw Object.assign(new Error("Production storage must be supplied by the application runtime."), {
      code: "STORAGE_CONFIGURATION",
    });
  }
  let publicOrigin = "";
  if (production && env.PUBLIC_BASE_URL) {
    try {
      const url = new URL(env.PUBLIC_BASE_URL);
      if (url.protocol !== "https:" || url.username || url.password ||
          url.search || url.hash || url.pathname !== "/") throw new Error();
      publicOrigin = url.origin;
    } catch {
      throw Object.assign(new Error("PUBLIC_BASE_URL must be the website's HTTPS origin without a path."), {
        code: "ENV_CONFIGURATION",
      });
    }
  }
  const store = options.store || createStore(
    options.dbPath || env.STAGING_DB_PATH || defaultDbPath,
    options.storagePath || env.STAGING_STORAGE_PATH || defaultStoragePath,
  );
  const passwordChangeAttempts = new Map();
  const storageGate = options.storageGate || createStorageGate();
  let workersStopped = false;
  const googleChallenges = new Map();
  const googleAttempts = new Map();
  const googleLinkAttempts = new Map();
  const applicationAttempts = new Map();
  const verificationAttempts = new Map();
  const invoiceSyncs = new Set();
  const checkoutLocks = new Set();
  const chapterCheckoutLocks = new Set();
  const accountClosureLocks = new Set();
  const accountNow = options.accountNow || Date.now;
  let accountMaintenanceRunning = false;
  const applicationStoragePath = options.applicationStoragePath ||
    env.TUTOR_APPLICATION_STORAGE_PATH || path.join(path.dirname(store.storagePath), "tutor-applications");
  const profilePhotoStoragePath = options.profilePhotoStoragePath ||
    path.join(path.dirname(store.storagePath), "profile-photos");
  const mailer = options.mailer || createMailer(env);
  const verificationNow = options.verificationNow || Date.now;
  const verification = createEmailVerification(store, {
    mailer, env: options.verificationEnv || env, now: verificationNow,
  });
  const passwordRecovery = createPasswordRecovery(store, {
    mailer, env: options.passwordRecoveryEnv || options.verificationEnv || env,
    now: options.passwordRecoveryNow || verificationNow, passwordRecord,
  });
  const outbox = createOutboxWorker(store, mailer, { now: verificationNow });
  const enquiryReplies = createEnquiryReplySender(store, mailer);
  const payments = createStripePayments(options.stripeEnv || env, options.stripeClient);
  const googleAuth = createGoogleAuth(options.googleEnv || env, options.googleClient);
  const renderMaterialPage = options.renderPdfPage || renderPdfPage;
  let applicationUploads = 0;
  let profilePhotoUploads = 0;
  let pdfRenders = 0;
  let googleVerifications = 0;
  const allowStagingActivation = !production && !payments.settings.configured &&
    env.STAGING_ALLOW_TEST_ACTIVATION === "true";
  const maintenanceNow = options.maintenanceNow || Date.now;

  function secureCookie(request) {
    return production || env.COOKIE_SECURE === "true" || request.socket.encrypted === true ||
      request.headers["x-forwarded-proto"] === "https";
  }

  function requestOrigin(request) {
    if (production) return publicOrigin || `https://${request.headers.host}`;
    return `${secureCookie(request) ? "https" : "http"}://${request.headers.host}`;
  }

  function sendRequestError(response, error, fallbackStatus = 500) {
    const status = Number.isInteger(error.statusCode) && error.statusCode >= 400 &&
      error.statusCode <= 599 ? error.statusCode : fallbackStatus;
    const concealed = production && status >= 500 && !error.safePaymentError;
    json(response, status, {
      error: concealed || !error.statusCode
        ? "The website could not complete the request. Please try again."
        : error.message,
      ...(!concealed && error.field ? { field: error.field } : {}),
      ...(!concealed && ["GOOGLE_LINK_REQUIRED", "ACCOUNT_PENDING_DELETION",
        "ACCOUNT_BILLING_PENDING", "ACCOUNT_INACTIVE"].includes(error.code) ? { code: error.code } : {}),
    });
  }

  function verificationRateLimit(request, action, limit, window = 3600000, identity) {
    const now = verificationNow();
    for (const [key, attempt] of verificationAttempts) {
      if (attempt.endsAt <= now) verificationAttempts.delete(key);
    }
    const key = `${action}:${identity || request.socket.remoteAddress || "unknown"}`;
    const attempt = verificationAttempts.get(key) || { count: 0, endsAt: now + window };
    if (attempt.count >= limit || verificationAttempts.size >= 10000) {
      throw Object.assign(new Error("Too many requests. Please wait before trying again."), { statusCode: 429 });
    }
    attempt.count++;
    verificationAttempts.set(key, attempt);
  }

  function flushSignupEmail(userId) {
    if (options.emailWorker === false || workersStopped) return;
    void storageGate.withShared(() => outbox.flush(undefined, false, { signupUserId: userId })).catch(() => {});
  }

  function requireVerifiedCustomer(response, user) {
    if (!needsEmailVerification(user)) return true;
    json(response, 403, {
      code: "EMAIL_VERIFICATION_REQUIRED",
      error: "Verify your email address before making a purchase. Open My Library to request a new verification email.",
    });
    return false;
  }

  async function currentMaintenance() {
    const now = maintenanceNow();
    let settings = (await store.read()).maintenance;
    if (maintenanceExpired(settings, now)) {
      settings = await store.update((database) => {
        if (maintenanceExpired(database.maintenance, now)) {
          database.maintenance.enabled = false;
          addActivity(database, "maintenance", "Maintenance ended automatically", database.maintenance.endsAt);
        }
        return database.maintenance;
      });
    }
    return publicMaintenance(settings, now);
  }

  function maintenanceUnavailable(response, settings) {
    json(response, 503, { code: "MAINTENANCE", error: settings.content.description, maintenance: settings },
      { "Retry-After": "60" });
  }

  async function requireSubscriptionSales(response) {
    if ((await store.read()).subscriptionsEnabled === true) return true;
    json(response, 403, {
      error: "New subscriptions are not available right now. You can buy individual materials instead.",
      code: "SUBSCRIPTIONS_DISABLED",
    });
    return false;
  }

  function discardProfilePhoto(file) {
    if (!file || file.type !== "image/png" || !/^[a-f0-9-]{36}\.png$/.test(file.storedFile)) return false;
    try {
      fs.unlinkSync(privateApplicationFile(profilePhotoStoragePath, file));
      return true;
    }
    catch (error) {
      if (error.statusCode !== 404 && error.code !== "ENOENT") {
        console.error("An unused profile photo could not be removed.");
        return false;
      }
      return true;
    }
  }

  async function revokeCustomerSessions(userId) {
    await store.update((database) => {
      database.sessions = (database.sessions || []).filter((session) => session.userId !== userId);
    });
    for (const [token, challenge] of googleChallenges) {
      if (challenge.userId === userId) googleChallenges.delete(token);
    }
  }

  function accountIsActive(user) {
    return user?.role !== "customer" || accountStatus(user) === "active";
  }

  function accountUnavailable(response, user) {
    const state = accountStatus(user);
    const deleting = state === "pending_deletion";
    const pending = user.billingCancellationPending === true;
    json(response, 403, {
      code: deleting ? "ACCOUNT_PENDING_DELETION" : pending ? "ACCOUNT_BILLING_PENDING" : "ACCOUNT_INACTIVE",
      error: deleting
        ? "This account is scheduled for deletion. You can register again after it is permanently deleted."
        : pending ? "Your account is restricted while subscription cancellation finishes. Please try again shortly."
          : "Your account is deactivated. Sign in and confirm reactivation to continue.",
      user: deleting ? null : safeUser(user),
      accountStatus: state, deleteAfter: user.deleteAfter || null,
      needsAccountReactivation: state === "deactivated",
    });
  }

  async function expireCustomerCheckouts(user) {
    const database = (await store.read());
    const attempts = database.checkoutAttempts.filter((item) => item.userId === user.id &&
      ["creating", "open", "complete"].includes(item.status));
    const orders = database.chapterOrders.filter((item) => item.userId === user.id &&
      ["creating", "open", "processing"].includes(item.status));
    for (const item of [...attempts, ...orders]) {
      const chapter = orders.includes(item);
      let sessionId = item.sessionId;
      if (!sessionId) {
        // Recover a timed-out creation with its original idempotency key.
        const created = chapter ? await payments.chapterCheckout(item) :
          await payments.checkout(item.customer, item.plan, item.billing, `checkout-${item.id}`);
        sessionId = created.sessionId;
        await store.update((data) => {
          const collection = chapter ? data.chapterOrders : data.checkoutAttempts;
          const saved = collection.find((record) => record.id === item.id);
          if (saved) saved.sessionId = sessionId;
        });
      }
      const session = await payments.checkoutSession(sessionId, user.id);
      if (chapter && (session.mode !== "payment" || session.metadata?.orderId !== item.id)) {
        throw Object.assign(new Error("An earlier payment needs to be checked before closing this account."), { statusCode: 409 });
      }
      const completedSubscription = !chapter && session.status === "complete";
      const providerCustomer = typeof session.customer === "string" ? session.customer : session.customer?.id;
      const providerSubscription = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      if (completedSubscription && (session.mode !== "subscription" ||
          !/^cus_[A-Za-z0-9_]+$/.test(providerCustomer || "") ||
          !/^sub_[A-Za-z0-9_]+$/.test(providerSubscription || ""))) {
        throw Object.assign(new Error("A completed subscription needs to be checked before closing this account."), { statusCode: 409 });
      }
      if (session.status === "open") await payments.expireCheckout(sessionId);
      await store.update((data) => {
        const saved = (chapter ? data.chapterOrders : data.checkoutAttempts).find((record) => record.id === item.id);
        if (!saved) return;
        const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
        const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
        if (!chapter && session.status === "complete") {
          // Checkout can finish before its webhook arrives. Retain the verified
          // bindings so closure also cancels that newly created subscription.
          if (/^sub_[A-Za-z0-9_]+$/.test(subscriptionId || "")) saved.stripeSubscriptionId = subscriptionId;
          if (/^cus_[A-Za-z0-9_]+$/.test(customerId || "")) {
            saved.customer.stripeCustomerId = customerId;
            const account = data.users.find((record) => record.id === user.id);
            if (account && !account.stripeCustomerId) account.stripeCustomerId = customerId;
          }
        }
        if (session.status !== "complete") {
          if (!["paid", "refunded", "fulfilled"].includes(saved.status)) saved.status = "expired";
        } else if (chapter && !["paid", "refunded"].includes(saved.status)) {
          saved.status = "processing";
        }
      });
    }
  }

  async function completeAccountClosure(userId) {
    const user = (await store.read()).users.find((item) => item.id === userId && item.role === "customer");
    if (!user || user.billingCancellationPending !== true) return !user?.billingCancellationPending;
    if (accountClosureLocks.has(userId) || checkoutLocks.has(userId) || chapterCheckoutLocks.has(userId)) return false;
    accountClosureLocks.add(userId);
    try {
      await expireCustomerCheckouts(user);
      const database = (await store.read());
      const current = database.users.find((item) => item.id === userId);
      const known = [
        ...database.subscriptions.filter((item) => item.userId === userId),
        ...database.checkoutAttempts.filter((item) => item.userId === userId && item.stripeSubscriptionId)
          .map((item) => ({ userId, provider: "stripe", stripeSubscriptionId: item.stripeSubscriptionId,
            stripeCustomerId: item.customer?.stripeCustomerId })),
      ];
      await payments.cancelCustomerSubscriptions(current, known);
      await store.update((data) => {
        const current = data.users.find((item) => item.id === userId);
        if (!current || current.billingCancellationPending !== true) return;
        finishAccountClosure(data, userId, accountNow());
        addActivity(data, "customer", current.accountStatus === "pending_deletion"
          ? "Customer deletion scheduled" : "Customer deactivated", userId);
      });
      return true;
    } catch {
      await store.update((data) => {
        const current = data.users.find((item) => item.id === userId);
        if (current?.billingCancellationPending) {
          current.billingCancellationError = "Subscription cancellation is pending. Check Stripe settings or retry.";
        }
      });
      return false;
    } finally {
      accountClosureLocks.delete(userId);
    }
  }

  async function permanentlyDeleteCustomer(userId) {
    const removed = await store.update((database) => {
      const result = purgeCustomer(database, userId, { now: accountNow() });
      if (result.profilePhoto) {
        database.retiredProfilePhotos ||= [];
        database.retiredProfilePhotos.push({
          type: result.profilePhoto.type, storedFile: result.profilePhoto.storedFile,
        });
      }
      addActivity(database, "customer", "Customer account permanently deleted", userId);
      return result;
    });
    await revokeCustomerSessions(userId);
    await removeRetiredProfilePhotos();
    return removed;
  }

  async function removeRetiredProfilePhotos() {
    const removed = ((await store.read()).retiredProfilePhotos || []).filter(discardProfilePhoto);
    if (removed.length) await store.update((database) => {
      database.retiredProfilePhotos = (database.retiredProfilePhotos || []).filter((file) =>
        !removed.some((item) => item.storedFile === file.storedFile && item.type === file.type));
    });
  }

  async function runAccountMaintenance() {
    if (accountMaintenanceRunning) return;
    accountMaintenanceRunning = true;
    try {
      const pending = (await store.read()).users.filter((user) =>
        user.role === "customer" && user.billingCancellationPending === true);
      for (const user of pending) await completeAccountClosure(user.id);
      for (const userId of dueCustomerDeletions((await store.read()), accountNow())) {
        await permanentlyDeleteCustomer(userId);
      }
      await removeRetiredProfilePhotos();
    } finally {
      accountMaintenanceRunning = false;
    }
  }

  async function saveTutorDetails(request, response, admin, id) {
    const body = await readJson(request);
    const previous = id ? (await store.read()).tutors.find((tutor) => tutor.id === id) : null;
    if (id && !previous) {
      json(response, 404, { error: "Tutor not found." });
      return;
    }
    const tutorId = id || `tutor_${crypto.randomUUID()}`;
    const proposed = { ...previous, ...normaliseTutor({ subjects: [], ...previous, ...body }, tutorId) };
    validateTuitionPublication(proposed);
    const photo = body.profilePhoto === undefined ? null : await validatePhoto(body.profilePhoto);
    const savedPhoto = photo ? saveApplicationFiles(applicationStoragePath, photo, null).photo : null;
    let tutor;
    try {
      tutor = await store.update((database) => {
        const currentAdmin = sessionUserFromDatabase(request, database);
        if (!currentAdmin || currentAdmin.id !== admin.id || currentAdmin.role !== "admin") {
          throw Object.assign(new Error("Owner sign-in is required."), { statusCode: 401 });
        }
        const index = id ? database.tutors.findIndex((item) => item.id === id) : -1;
        if (id && index < 0) throw Object.assign(new Error("Tutor not found."), { statusCode: 404 });
        const current = index < 0 ? null : database.tutors[index];
        const updated = {
          ...current,
          ...normaliseTutor({ subjects: [], ...current, ...body }, tutorId),
          ...(savedPhoto ? { profilePhoto: savedPhoto } : {}),
        };
        validateTuitionPublication(updated);
        if (index < 0) database.tutors.push(updated);
        else database.tutors[index] = updated;
        ensureTeacherCodes(database);
        addActivity(database, "tutor", id ? "Tutor details updated" : "Tutor added", updated.name);
        return updated;
      });
    } catch (error) {
      if (savedPhoto) fs.unlinkSync(path.join(applicationStoragePath, savedPhoto.storedFile));
      throw error;
    }
    json(response, id ? 200 : 201, { tutor });
  }

  function sessionUserFromDatabase(request, database) {
    const token = parseCookie(request.headers.cookie).igcse_session;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const session = (database.sessions || []).find((item) => item.tokenHash === tokenHash && item.expiresAt > Date.now());
    return session ? database.users.find((user) => user.id === session.userId) || null : null;
  }

  async function sessionUser(request) {
    return sessionUserFromDatabase(request, await store.read());
  }

  async function requireUser(request, response, role, { allowInactive = false } = {}) {
    const user = await sessionUser(request);
    if (!user) {
      json(response, 401, { error: "Sign in to continue." });
      return null;
    }
    if (role && user.role !== role) {
      json(response, 403, { error: "You do not have access to this area." });
      return null;
    }
    if (!allowInactive && !accountIsActive(user)) {
      accountUnavailable(response, user);
      return null;
    }
    return user;
  }

  async function materialAccess(request, response, id, { allowPreview = false } = {}) {
    const database = (await store.read());
    // Resolve both identity and entitlement from the same committed snapshot.
    let user = sessionUserFromDatabase(request, database);
    if (!allowPreview && (!user || user.role !== "customer" || !accountIsActive(user))) {
      if (user && !accountIsActive(user)) accountUnavailable(response, user);
      else json(response, user ? 403 : 401, { error: user ? "You do not have access to this area." : "Sign in to continue." });
      return null;
    }
    if (user && !accountIsActive(user)) user = null;
    const subscription = user?.role === "customer" ? activeSubscription(database, user.id) : null;
    const plan = database.plans.find((item) => item.id === subscription?.planId && item.published);
    const purchased = user?.role === "customer" && ownsChapter(database, user.id, id);
    const resource = database.resources.find((item) => Number(item.id) === Number(id) && (item.published || purchased));
    if (!resource) {
      json(response, 404, { error: "This material is unavailable." });
      return null;
    }
    const fullAccess = purchased || subscription && plan &&
      (plan.id === "complete" || (plan.id === "ks3" && resource.stage === "KS3") ||
        (plan.id === "ks4" && resource.stage === "KS4"));
    if (!allowPreview && !fullAccess) {
      json(response, 403, { error: "Your subscription does not include this material, or access has ended." });
      return null;
    }
    return { user, resource, subscription, purchased, preview: !fullAccess };
  }

  async function writeMaterial(request, response, user, id) {
    if (id && user.role === "tutor" &&
        !(await store.read()).resources.some((item) => Number(item.id) === id && item.createdBy === user.id)) {
      json(response, 404, { error: "Material not found or not assigned to you." });
      return;
    }
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      json(response, 400, { error: "Enter the material details." });
      return;
    }
    let upload;
    try {
      if (body.fileData !== undefined && (typeof body.fileData !== "string" || !body.fileData)) {
        throw Object.assign(new Error("Choose a valid PDF to upload."), { statusCode: 400 });
      }
      upload = await validatePdfUpload(body);
    } catch (error) {
      error.field = "file";
      throw error;
    }
    const currentUser = await requireUser(request, response);
    if (!currentUser || currentUser.id !== user.id) return;
    if (currentUser.role !== user.role || !["admin", "tutor"].includes(currentUser.role)) {
      json(response, 403, { error: "Tutor or owner access is required." });
      return;
    }
    const resource = await store.update((database) => {
      const previous = id ? database.resources.find((item) => Number(item.id) === Number(id)) : null;
      if (id && (!previous || (user.role === "tutor" && previous.createdBy !== user.id))) {
        throw Object.assign(new Error("Material not found or not assigned to you."), { statusCode: 404 });
      }
      const nextId = id || Math.max(0, ...database.resources.map((item) => Number(item.id))) + 1;
      const updated = normaliseResource({ ...previous, ...body }, nextId);
      // Only the owner price endpoint can change one-time chapter sales.
      updated.chapterEnabled = previous?.chapterEnabled === true;
      if (previous?.chapterPrice !== undefined) updated.chapterPrice = previous.chapterPrice;
      // Never accept a client-supplied private path or author identity.
      updated.storedFile = previous?.storedFile || "";
      updated.fileName = previous?.fileName || "";
      updated.pageCount = previous?.pageCount || 0;
      updated.createdBy = previous?.createdBy || (previous ? database.users.find((item) => item.role === "admin")?.id : user.id);
      validateResource(updated);
      saveMaterialFile(store.storagePath, updated, body, upload);
      if (updated.published && !updated.storedFile && (!previous || user.role === "tutor")) {
        throw Object.assign(new Error("Upload a PDF before publishing this material."), { statusCode: 400 });
      }
      if (previous) database.resources[database.resources.indexOf(previous)] = updated;
      else database.resources.push(updated);
      syncMaterialSubjects(database);
      addActivity(database, "material", previous ? "Learning material updated" : "Learning material added", updated.title);
      return updated;
    });
    json(response, id ? 200 : 201, { resource });
  }

  async function removeMaterialPdf(response, user, id) {
    let moved;
    let resource;
    try {
      resource = await store.update((database) => {
        const current = database.resources.find((item) => Number(item.id) === id);
        if (!current || (user.role === "tutor" && current.createdBy !== user.id)) {
          throw Object.assign(new Error("Material not found or not assigned to you."), { statusCode: 404 });
        }
        if (!current.storedFile) return current;
        const source = privatePdfPath(store.storagePath, current);
        const archiveDirectory = path.join(store.storagePath, ".removed");
        fs.mkdirSync(archiveDirectory, { recursive: true, mode: 0o700 });
        const archiveStat = fs.lstatSync(archiveDirectory);
        if (!archiveStat.isDirectory() || archiveStat.isSymbolicLink()) {
          throw new Error("The private PDF recovery folder is unavailable.");
        }
        const destination = path.join(archiveDirectory, `${current.id}-${crypto.randomUUID()}.pdf`);
        fs.renameSync(source, destination);
        moved = { source, destination };
        current.storedFile = "";
        current.fileName = "";
        current.pageCount = 0;
        addActivity(database, "material", "PDF removed", current.title);
        return current;
      });
    } catch (error) {
      // Keep the original readable if saving its detached record fails.
      if (moved) fs.renameSync(moved.destination, moved.source);
      throw error;
    }
    json(response, 200, { resource });
  }

  async function createSession(request, response, user) {
    const previous = parseCookie(request.headers.cookie).igcse_session;
    const previousHash = previous ? crypto.createHash("sha256").update(previous).digest("hex") : null;
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const now = Date.now();
    await store.update((database) => {
      // A delayed login cannot revive a deleted account or a password changed mid-request.
      const current = database.users.find((item) => item.id === user.id);
      if (!current || current.passwordChangedAt !== user.passwordChangedAt ||
          current.hash !== user.hash || current.salt !== user.salt ||
          accountStatus(current) === "pending_deletion") {
        throw Object.assign(new Error("Sign in again to continue."), { statusCode: 401 });
      }
      database.sessions = (database.sessions || []).filter((item) => item.expiresAt > now && item.tokenHash !== previousHash);
      database.sessions.push({ tokenHash, userId: user.id, expiresAt: now + 8 * 60 * 60 * 1000 });
    });
    const secure = secureCookie(request);
    response.setHeader("Set-Cookie", `igcse_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=28800${secure ? "; Secure" : ""}`);
  }

  async function clearSession(request, response) {
    const token = parseCookie(request.headers.cookie).igcse_session;
    if (token) {
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      await store.update((database) => {
        database.sessions = (database.sessions || []).filter((item) => item.tokenHash !== tokenHash);
      });
    }
    response.setHeader("Set-Cookie", `igcse_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureCookie(request) ? "; Secure" : ""}`);
  }

  function googleCookie(request, token, maxAge = 300) {
    const secure = secureCookie(request);
    return `igcse_google=${token}; HttpOnly; Path=/api/auth/google; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  }

  function checkGoogleRequest(request) {
    if (!googleAuth.settings.configured) {
      throw Object.assign(new Error("Google sign-in is not configured yet."), { statusCode: 503 });
    }
    if (request.headers.origin !== requestOrigin(request)) {
      throw Object.assign(new Error("Open Google sign-in from this website."), { statusCode: 403 });
    }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
      throw Object.assign(new Error("Send Google sign-in details as JSON."), { statusCode: 415 });
    }
    const now = Date.now();
    for (const [key, entry] of googleAttempts) if (entry.expiresAt <= now) googleAttempts.delete(key);
    for (const [key, entry] of googleChallenges) if (entry.expiresAt <= now) googleChallenges.delete(key);
    const address = request.socket.remoteAddress || "unknown";
    const attempt = googleAttempts.get(address) || { count: 0, expiresAt: now + 15 * 60 * 1000 };
    attempt.count++;
    googleAttempts.set(address, attempt);
    if (attempt.count > 60 || googleAttempts.size > 10000 || googleChallenges.size >= 5000) {
      throw Object.assign(new Error("Too many Google sign-in attempts. Please try again in 15 minutes."), { statusCode: 429 });
    }
  }

  async function handleGoogleChallenge(request, response) {
    checkGoogleRequest(request);
    const body = await readJson(request);
    if (!["signin", "link"].includes(body.intent) ||
        Object.keys(body).some((key) => !["intent", "currentPassword"].includes(key))) {
      throw Object.assign(new Error("Choose sign-in or account linking."), { statusCode: 400 });
    }
    const user = await sessionUser(request);
    if (body.intent === "signin" && user) {
      throw Object.assign(new Error("You are already signed in."), { statusCode: 409 });
    }
    if (body.intent === "link") {
      if (!user) { json(response, 401, { error: "Sign in with your website password before linking Google." }); return; }
      if (user.role !== "customer") { json(response, 403, { error: "Google sign-in is available for customer accounts." }); return; }
      if (!accountIsActive(user)) { accountUnavailable(response, user); return; }
      if (user.googleSubject) { json(response, 409, { error: "Google is already linked to this account." }); return; }
      if (typeof body.currentPassword !== "string" || !body.currentPassword || body.currentPassword.length > 1024) {
        json(response, 400, { error: "Enter your current website password." }); return;
      }
      const now = Date.now();
      for (const [key, entry] of googleLinkAttempts) if (entry.expiresAt <= now) googleLinkAttempts.delete(key);
      const attempts = googleLinkAttempts.get(user.id) || { failures: 0, expiresAt: now + 15 * 60 * 1000 };
      if (attempts.failures >= 5) {
        json(response, 429, { error: "Too many password attempts. Please wait 15 minutes." }); return;
      }
      if (!comparePassword(body.currentPassword, user)) {
        attempts.failures++;
        googleLinkAttempts.set(user.id, attempts);
        json(response, 403, { error: "Your current website password is incorrect." }); return;
      }
      googleLinkAttempts.delete(user.id);
    }
    const token = crypto.randomBytes(32).toString("hex");
    const previous = parseCookie(request.headers.cookie).igcse_google;
    if (previous) googleChallenges.delete(previous);
    const challenge = {
      nonce: crypto.randomBytes(32).toString("hex"), intent: body.intent,
      userId: user?.id || null, passwordHash: user?.hash || null,
      sessionToken: parseCookie(request.headers.cookie).igcse_session || null,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    googleChallenges.set(token, challenge);
    response.setHeader("Set-Cookie", googleCookie(request, token));
    json(response, 200, { nonce: challenge.nonce, clientId: googleAuth.settings.clientId });
  }

  async function handleGoogleCredential(request, response) {
    checkGoogleRequest(request);
    const body = await readJson(request);
    if (Object.keys(body).some((key) => key !== "credential")) {
      json(response, 400, { error: "Send only the Google sign-in response." }); return;
    }
    const token = parseCookie(request.headers.cookie).igcse_google;
    const challenge = token && googleChallenges.get(token);
    // Consume before any await so concurrent requests cannot replay this challenge.
    if (token) googleChallenges.delete(token);
    response.setHeader("Set-Cookie", googleCookie(request, "", 0));
    if (!challenge || challenge.expiresAt <= Date.now()) {
      json(response, 401, { error: "Google sign-in has expired. Please start again." }); return;
    }
    if (googleVerifications >= 8) {
      json(response, 429, { error: "Google sign-in is busy. Please try again shortly." }); return;
    }
    googleVerifications++;
    try {
      const identity = await googleAuth.verify(body.credential, challenge.nonce);
      const currentUser = await sessionUser(request);
      if (challenge.expiresAt <= Date.now() ||
          (parseCookie(request.headers.cookie).igcse_session || null) !== challenge.sessionToken ||
          (currentUser?.id || null) !== challenge.userId ||
          (challenge.intent === "link" && currentUser?.hash !== challenge.passwordHash)) {
        json(response, 401, { error: "Your account session has changed. Please start Google sign-in again." }); return;
      }
      let created = false;
      const user = await store.update((database) => {
        const linked = database.users.find((item) => item.googleSubject === identity.subject);
        if (linked && accountStatus(linked) === "pending_deletion") {
          throw Object.assign(new Error("This account is scheduled for deletion. You can register again after it is permanently deleted."), {
            statusCode: 403, code: "ACCOUNT_PENDING_DELETION",
          });
        }
        if (challenge.intent === "link") {
          const account = database.users.find((item) => item.id === challenge.userId);
          if (sessionUserFromDatabase(request, database)?.id !== challenge.userId ||
              !account || account.role !== "customer" || !accountIsActive(account) || account.hash !== challenge.passwordHash) {
            throw Object.assign(new Error("Sign in again before linking Google."), { statusCode: 401 });
          }
          if (account.googleSubject || linked) {
            throw Object.assign(new Error("This Google account is already linked. Use its existing account."), { statusCode: 409 });
          }
          if (account.email !== identity.email) {
            throw Object.assign(new Error("Choose the Google account with the same email as your website account."), { statusCode: 409 });
          }
          account.googleSubject = identity.subject;
          account.googleEmail = identity.email;
          account.googleLinkedAt = new Date().toISOString();
          if (identity.emailAuthoritative) {
            account.emailVerifiedAt = new Date(verificationNow()).toISOString();
            if (account.emailVerification) {
              delete account.emailVerification.tokenHash;
              delete account.emailVerification.expiresAt;
            }
            cancelVerificationJobs(database, account.id);
          }
          addActivity(database, "security", "Google sign-in linked", account.email);
          return account;
        }
        if (linked) {
          if (linked.role !== "customer") {
            throw Object.assign(new Error("Use the owner or tutor password sign-in for this account."), { statusCode: 403 });
          }
          if (identity.emailAuthoritative && identity.email === linked.email) {
            linked.emailVerifiedAt ||= new Date(verificationNow()).toISOString();
            if (linked.emailVerification) {
              delete linked.emailVerification.tokenHash;
              delete linked.emailVerification.expiresAt;
            }
            cancelVerificationJobs(database, linked.id);
          }
          return linked;
        }
        if (database.users.some((item) => item.email === identity.email)) {
          throw Object.assign(new Error("An account already uses this email. Sign in with your website password."), {
            statusCode: 409, code: "GOOGLE_LINK_REQUIRED",
          });
        }
        const account = {
          id: `usr_${crypto.randomUUID()}`, role: "customer", name: identity.name, email: identity.email,
          googleSubject: identity.subject, googleEmail: identity.email,
          googleLinkedAt: new Date().toISOString(), createdAt: new Date().toISOString(),
          stripeCustomerId: null,
          emailVerificationRequired: !identity.emailAuthoritative,
          ...(identity.emailAuthoritative ? { emailVerifiedAt: new Date(verificationNow()).toISOString() } : {}),
        };
        if (needsEmailVerification(account)) verification.queue(database, account);
        else verification.queueGoogleWelcome(database, account);
        database.users.push(account);
        addActivity(database, "customer", "Customer account created with Google", account.email);
        created = true;
        return account;
      });
      await createSession(request, response, user);
      response.setHeader("Set-Cookie", [
        response.getHeader("Set-Cookie"), googleCookie(request, "", 0),
      ]);
      json(response, created ? 201 : 200, {
        user: safeUser(user), subscription: accountIsActive(user) ? publicSubscription(accountSubscription((await store.read()), user.id)) : null,
        created, linked: challenge.intent === "link",
        needsAccountReactivation: accountStatus(user) === "deactivated",
      });
      if (created) flushSignupEmail(user.id);
    } finally {
      googleVerifications--;
    }
  }

  async function handleStripeWebhook(request, response) {
    // Verify the exact request body before parsing or changing any records.
    const raw = await readBody(request, 1024 * 1024);
    const event = payments.event(raw, request.headers["stripe-signature"]);
    if ((await store.read()).webhookEvents.some((item) => item.id === event.id)) {
      json(response, 200, { received: true });
      return;
    }
    const chapterSession = await payments.chapterSessionForEvent(event);
    if (chapterSession || event.type === "charge.refunded") {
      await store.update((database) => {
        if (database.webhookEvents.some((item) => item.id === event.id)) return;
        if (chapterSession) {
          const result = applyChapterSession(database, chapterSession, event.created);
          if (result?.newlyPaid) addActivity(database, "payment", "Chapter payment confirmed", result.order.id);
        } else applyChapterRefund(database, event.data.object);
        database.webhookEvents.unshift({ id: event.id, type: event.type, receivedAt: new Date().toISOString() });
      });
      json(response, 200, { received: true });
      return;
    }
    const current = await payments.subscriptionForEvent(event);
    const paidInvoices = await payments.paidInvoicesForEvent(event, current);
    if (current) {
      const snapshot = (await store.read());
      const userId = current.metadata?.userId;
      const user = snapshot.users.find((item) => item.id === userId && item.role === "customer");
      const closed = snapshot.subscriptions.find((item) => item.userId === userId &&
        item.stripeSubscriptionId === current.id && item.accountClosureCancelledAt);
      const closedAttempt = snapshot.checkoutAttempts.find((item) => item.userId === userId &&
        item.stripeSubscriptionId === current.id && item.accountClosureAt);
      if (user && !accountIsActive(user)) {
        // Persist the provider binding before cancellation. A transport failure
        // leaves the account restricted and the durable worker can retry it.
        await store.update((database) => {
          const account = database.users.find((item) => item.id === userId);
          account.billingCancellationPending = true;
          account.accountStatus = ["pending_deletion", "deletion_pending_billing"].includes(accountStatus(account))
            ? "deletion_pending_billing" : "deactivating";
          if (!database.subscriptions.some((item) => item.stripeSubscriptionId === current.id)) {
            database.subscriptions.push({
              id: `sub_${crypto.randomUUID()}`, userId, planId: current.metadata?.planId,
              billing: current.metadata?.billing, provider: "stripe",
              stripeSubscriptionId: current.id,
              status: "cancelled", cancelAtPeriodEnd: false,
              currentPeriodEnd: account.deactivatedAt || account.deletionRequestedAt || new Date(accountNow()).toISOString(),
              accountClosureCancelledAt: account.deactivatedAt || account.deletionRequestedAt || new Date(accountNow()).toISOString(),
            });
          }
        });
        await revokeCustomerSessions(userId);
        if (!await completeAccountClosure(userId)) {
          throw Object.assign(new Error("Subscription cancellation is pending. Retry this payment notification."), { statusCode: 503 });
        }
      } else if (user && (closed || closedAttempt)) {
        // Reactivation can have a new subscription. Cancel only the old one.
        await payments.cancelAccountClosedSubscription(user, closed || {
          userId, stripeSubscriptionId: current.id, provider: "stripe",
          accountClosureCancelledAt: closedAttempt.accountClosureAt,
        });
      } else if (!user) {
        const deleted = (snapshot.deletedCustomers || []).find((item) => item.userId === userId);
        if (deleted) {
          await payments.cancelCustomerSubscriptions({ id: userId, role: "customer" }, [
            { userId, provider: "stripe", stripeSubscriptionId: current.id },
          ]);
        }
      }
    }
    await store.update((database) => {
      if (database.webhookEvents.some((item) => item.id === event.id)) return;
      const result = current && applySubscription(database, current);
      for (const invoice of paidInvoices) savePaidInvoice(database, invoice, current, event.created);
      if (result) {
        if (event.type.startsWith("checkout.session.")) {
          const checkout = event.data.object;
          const attempt = database.checkoutAttempts.find((item) => item.userId === result.record.userId &&
            (item.sessionId === checkout.id || (!item.sessionId &&
              checkout.client_reference_id === item.userId && checkout.metadata?.planId === item.planId &&
              checkout.metadata?.billing === item.billing)));
          if (attempt) {
            attempt.sessionId = checkout.id;
            attempt.stripeSubscriptionId = current.id;
            if (["creating", "open"].includes(attempt.status)) attempt.status = "complete";
          }
        }
        if (!subscriptionIsOngoing(result.record.status)) {
          database.checkoutAttempts.filter((attempt) => attempt.stripeSubscriptionId === current.id)
            .forEach((attempt) => { attempt.status = "fulfilled"; });
        }
        if (result.newlyPaid) {
          database.checkoutAttempts.filter((attempt) => attempt.userId === result.record.userId &&
            attempt.planId === result.record.planId && attempt.billing === result.record.billing &&
            ["creating", "open", "complete"].includes(attempt.status))
            .forEach((attempt) => { attempt.status = "fulfilled"; });
        }
        addActivity(database, result.newlyPaid ? "payment" : "subscription",
          result.newlyPaid ? "Stripe payment confirmed" : `Stripe subscription ${result.record.status}`,
          result.record.stripeSubscriptionId);
      }
      database.webhookEvents.unshift({
        id: event.id,
        type: event.type,
        receivedAt: new Date().toISOString(),
      });
    });
    json(response, 200, { received: true });
  }

  async function handleApi(request, response, url) {
    const method = request.method || "GET";
    const pathname = url.pathname;

    if (method === "POST" && pathname === "/api/webhooks/stripe") {
      await handleStripeWebhook(request, response);
      return;
    }

    if (!["GET", "HEAD"].includes(method) && request.headers.origin) {
      let origin;
      try { origin = new URL(request.headers.origin); } catch {}
      if (!origin || (production
        ? origin.origin !== requestOrigin(request) || origin.href !== `${origin.origin}/`
        : origin.host !== request.headers.host)) {
        json(response, 403, { error: "Cross-site requests are not allowed." });
        return;
      }
    }

    const maintenance = await currentMaintenance();
    const bypass = (await sessionUser(request))?.role === "admin";
    if (method === "GET" && pathname === "/api/maintenance") {
      json(response, 200, { maintenance, bypass });
      return;
    }
    const maintenanceEntry = [
      "/api/status", "/api/auth/login", "/api/auth/logout",
      "/api/auth/verify-email", "/api/auth/resend-verification",
      "/api/auth/forgot-password", "/api/auth/reset-password",
      "/api/account/deactivate", "/api/account/delete", "/api/account/reactivate",
    ].includes(pathname);
    if (maintenance.enabled && !bypass && !maintenanceEntry) {
      maintenanceUnavailable(response, maintenance);
      return;
    }

    if (method === "GET" && pathname === "/api/status") {
      const user = await sessionUser(request);
      const database = (await store.read());
      const activeCustomer = user?.role === "customer" && accountIsActive(user);
      const deleting = user?.role === "customer" && accountStatus(user) === "pending_deletion";
      if (deleting) await clearSession(request, response);
      const subscription =
        activeCustomer ? accountSubscription(database, user.id) : null;
      json(response, 200, {
        mode: production ? "production" : "staging",
        maintenance,
        stripeConfigured: payments.settings.configured,
        stripeMode: payments.settings.mode,
        allowStagingActivation,
        subscriptionsEnabled: database.subscriptionsEnabled,
        google: { enabled: googleAuth.settings.configured, clientId: googleAuth.settings.clientId },
        user: deleting ? null : safeUser(user),
        accountStatus: user?.role === "customer" ? accountStatus(user) : null,
        deleteAfter: deleting ? user.deleteAfter : null,
        needsAccountReactivation: user?.role === "customer" && accountStatus(user) === "deactivated",
        subscription: maintenance.enabled && !bypass ? null : publicSubscription(subscription),
        checkout: !maintenance.enabled && activeCustomer ? publicCheckout(database, user.id) : null,
        chapters: !maintenance.enabled && activeCustomer ? chapterAccount(database, user.id, publicResource) : null,
      });
      return;
    }

    if (method === "POST" && ["/api/account/deactivate", "/api/account/delete", "/api/account/reactivate"].includes(pathname)) {
      const user = await requireUser(request, response, "customer", { allowInactive: true });
      if (!user) return;
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
        json(response, 415, { error: "Send account changes as JSON." }); return;
      }
      const body = await readJson(request);
      const action = pathname.split("/").at(-1);
      const confirmation = action === "reactivate" ? true : action.toUpperCase();
      if (Object.keys(body).length !== 1 || body.confirmation !== confirmation) {
        json(response, 400, { error: "Confirm this account change before continuing." }); return;
      }
      const currentUser = await requireUser(request, response, "customer", { allowInactive: true });
      if (!currentUser || currentUser.id !== user.id) return;
      if (action === "reactivate") {
        const updated = await store.update((database) => {
          const account = reactivateAccount(database, user.id, accountNow());
          addActivity(database, "customer", "Customer reactivated their account", user.id);
          return account;
        });
        await revokeCustomerSessions(user.id);
        await createSession(request, response, updated);
        json(response, 200, { user: safeUser(updated), subscription: null,
          message: "Your account is active again. Previous subscriptions remain cancelled." });
        return;
      }
      await store.update((database) => {
        const account = beginAccountClosure(database, user.id, action, accountNow());
        cancelVerificationJobs(database, user.id);
        cancelPasswordResetJobs(database, user.id);
        delete account.passwordReset;
        if (account.emailVerification) {
          delete account.emailVerification.tokenHash;
          delete account.emailVerification.expiresAt;
        }
        for (const job of database.mailOutbox.filter((item) => item.userId === user.id &&
          ["pending", "sending"].includes(item.status))) {
          job.status = "cancelled";
          delete job.text; delete job.html; delete job.inlineLogo;
        }
      });
      await revokeCustomerSessions(user.id);
      const completed = await completeAccountClosure(user.id);
      const updated = (await store.read()).users.find((item) => item.id === user.id);
      if (!completed || updated.billingCancellationPending) {
        await createSession(request, response, updated);
        json(response, 202, { user: safeUser(updated), subscription: null,
          accountStatus: accountStatus(updated), billingCancellationPending: true,
          message: "Your account is restricted. Subscription cancellation is still pending and will retry automatically. No further purchases are allowed." });
        return;
      }
      await revokeCustomerSessions(user.id);
      await clearSession(request, response);
      json(response, 200, { user: null, subscription: null, accountStatus: accountStatus(updated),
        deleteAfter: updated.deleteAfter || null,
        message: accountStatus(updated) === "pending_deletion"
          ? "Your subscriptions are cancelled. Your account is scheduled for permanent deletion after 60 days."
          : "Your account is deactivated and all subscriptions are cancelled. Sign in to reactivate without restarting billing." });
      return;
    }

    if (method === "GET" && pathname === "/api/catalog") {
      const database = (await store.read());
      json(response, 200, {
        homepage: database.homepage,
        websitePages: publicWebsitePages(database),
        subscriptionsEnabled: database.subscriptionsEnabled,
        annualDiscountPercent: database.annualDiscountPercent,
        subjects: database.subjects.filter((subject) => subject.published),
        materialSubjects: database.materialSubjects,
        plans: database.plans.filter((plan) => plan.published),
        resources: database.resources
          .filter((resource) => resource.published)
          .map(publicResource),
        tuitionTutors: database.tutors.filter(tuitionProfileIsPublished).map(publicTuitionProfile),
        tuitionTextFormats: publicTuitionFormats(database),
      });
      return;
    }

    if (method === "GET" && pathname === "/api/account/chapters") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      json(response, 200, { chapters: chapterAccount((await store.read()), user.id, publicResource) });
      return;
    }

    const chapterPriceMatch = pathname.match(/^\/api\/admin\/chapters\/(\d+)$/);
    if (method === "PUT" && chapterPriceMatch) {
      const user = await requireUser(request, response, "admin");
      if (!user) return;
      const body = await readJson(request);
      const settings = chapterSettings(body);
      if (!(await store.read()).resources.some((entry) => entry.id === Number(chapterPriceMatch[1]))) {
        throw Object.assign(new Error("Material not found."), { statusCode: 404 });
      }
      const upload = await validatePdfUpload(body);
      // PDF validation is asynchronous: check that this is still the same owner.
      const currentUser = await requireUser(request, response, "admin");
      if (!currentUser) return;
      if (currentUser.id !== user.id) throw Object.assign(new Error("Sign in again before saving this chapter."), { statusCode: 403 });
      let createdPdf;
      let resource;
      try {
        resource = await store.update((database) => {
          const item = database.resources.find((entry) => entry.id === Number(chapterPriceMatch[1]));
          if (!item) throw Object.assign(new Error("Material not found."), { statusCode: 404 });
          if (upload) {
            const filename = `${item.id}-${Date.now()}-${crypto.randomUUID()}.pdf`;
            const pdfPath = path.join(store.storagePath, filename);
            const descriptor = fs.openSync(pdfPath, "wx", 0o600);
            createdPdf = pdfPath;
            try { fs.writeFileSync(descriptor, upload.bytes); }
            finally { fs.closeSync(descriptor); }
            Object.assign(item, {
              storedFile: filename, fileName: cleanText(body.fileName || "chapter.pdf", 180), pageCount: upload.pageCount,
            });
          }
          Object.assign(item, settings);
          addActivity(database, "material", upload ? "Chapter price and PDF updated" : "Chapter price updated", item.title);
          return item;
        });
      } catch (error) {
        // Remove only this attempt's new file if the database could not commit.
        // The previous PDF and all customer purchases remain untouched.
        if (createdPdf) fs.unlinkSync(createdPdf);
        throw error;
      }
      json(response, 200, { resource });
      return;
    }

    if (method === "POST" && ["/api/payments/chapters/checkout", "/api/payments/chapters/cancel"].includes(pathname)) {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      if (pathname.endsWith("/checkout") && !requireVerifiedCustomer(response, user)) return;
      const body = await readJson(request);
      if (!await requireUser(request, response, "customer")) return;
      const cancel = pathname.endsWith("/cancel");
      if (cancel && Object.keys(body).length) throw Object.assign(new Error("Cancellation does not accept order or customer details."), { statusCode: 400 });
      const cart = cancel ? null : chapterCart(body);
      if (chapterCheckoutLocks.has(user.id)) throw Object.assign(new Error("Your chapter checkout is already being checked. Please wait."), { statusCode: 409 });
      chapterCheckoutLocks.add(user.id);
      try {
        let order = pendingChapterOrder((await store.read()), user.id);
        if (!order && cancel) { json(response, 200, { cancelled: true }); return; }
        if (order?.status === "processing") throw Object.assign(new Error("Payment confirmation is pending. Please do not pay again."), { statusCode: 409 });
        if (order && !order.sessionId && Date.now() - new Date(order.createdAt).getTime() > 23 * 3600000) {
          throw Object.assign(new Error("Your earlier payment attempt needs to be checked by the owner before trying again."), { statusCode: 409 });
        }
        if (order && !cancel && order.items.map((item) => item.id).sort((a, b) => a - b).join(",") !== cart.ids.join(",")) {
          throw Object.assign(new Error("Continue or cancel your existing chapter checkout before choosing different chapters."), { statusCode: 409 });
        }
        let openSession;
        if (order?.sessionId) {
          const session = await payments.checkoutSession(order.sessionId, user.id);
          if (session.metadata?.orderId !== order.id || session.mode !== "payment") throw Object.assign(new Error("The chapter checkout could not be matched."), { statusCode: 409 });
          if (session.status === "complete") {
            await store.update((database) => {
              const saved = database.chapterOrders.find((item) => item.id === order.id);
              if (!["paid", "refunded"].includes(saved.status)) saved.status = "processing";
            });
            throw Object.assign(new Error("Your checkout is complete. Wait for payment confirmation; do not pay again."), { statusCode: 409 });
          }
          if (session.status === "expired") {
            await store.update((database) => {
              const saved = database.chapterOrders.find((item) => item.id === order.id);
              if (!["paid", "refunded"].includes(saved.status)) saved.status = "expired";
            });
            order = null;
          } else openSession = session;
        }
        if (!order) {
          if (cancel) { json(response, 200, { cancelled: true }); return; }
          if (!await requireUser(request, response, "customer")) return;
          order = await store.update((database) => {
            const saved = createChapterOrder(database, user, cart);
            database.chapterOrders.push(saved);
            return saved;
          });
        }
        const session = openSession || await payments.chapterCheckout(order);
        await store.update((database) => {
          const saved = database.chapterOrders.find((item) => item.id === order.id);
          saved.sessionId = session.sessionId || session.id;
          if (saved.status === "creating") saved.status = "open";
        });
        if (!await requireUser(request, response, "customer")) return;
        if (cancel) {
          await payments.expireCheckout(session.sessionId || session.id);
          await store.update((database) => {
            const saved = database.chapterOrders.find((item) => item.id === order.id);
            if (saved.status === "open") saved.status = "expired";
          });
          json(response, 200, { cancelled: true });
        } else {
          json(response, 200, { url: session.url });
        }
      } finally {
        chapterCheckoutLocks.delete(user.id);
        void storageGate.withShared(() => completeAccountClosure(user.id)).catch(() => {
          console.error("Pending customer subscription cancellation will retry.");
        });
      }
      return;
    }

    const tuitionPhotoMatch = pathname.match(/^\/api\/tutors\/([a-zA-Z0-9_-]+)\/photo$/);
    if (method === "GET" && tuitionPhotoMatch) {
      const tutor = (await store.read()).tutors.find((item) => item.id === tuitionPhotoMatch[1] && tuitionProfileIsPublished(item));
      const file = tutor?.profilePhoto;
      if (!file || file.type !== "image/png" || !/^[a-f0-9-]{36}\.png$/.test(file.storedFile)) {
        json(response, 404, { error: "Tutor photo not found." });
        return;
      }
      const bytes = fs.readFileSync(privateApplicationFile(applicationStoragePath, file));
      response.writeHead(200, {
        "Content-Type": "image/png", "Content-Length": bytes.length,
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      response.end(bytes);
      return;
    }

    if (method === "POST" && pathname === "/api/tutor-applications") {
      const now = Date.now();
      for (const [key, entry] of applicationAttempts) {
        if (entry.expiresAt <= now) applicationAttempts.delete(key);
      }
      // Do not trust a caller-supplied forwarding header for this anonymous upload limit.
      const address = request.socket.remoteAddress || "unknown";
      const attempts = applicationAttempts.get(address) || { count: 0, expiresAt: now + 60 * 60 * 1000 };
      attempts.count++;
      applicationAttempts.set(address, attempts);
      if (attempts.count > 10 || applicationAttempts.size > 10000 || applicationUploads >= 2) {
        json(response, 429, { error: "Too many application attempts. Please try again later." }, { "Retry-After": "3600" });
        return;
      }
      applicationUploads++;
      try {
        const body = await readJson(request);
        if (typeof body.requestId !== "string" ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId)) {
          json(response, 400, { error: "Refresh the form and try again." });
          return;
        }
        const reply = async (tutor, status) => json(response, status, {
          applicationId: tutor.applicationId,
          message: "Thank you for applying to be a tutor. We have received your application and will contact you about the next steps.",
          confirmationEmail: mailSummary((await store.read()), tutor.applicationId).applicant.status,
        });
        const previous = (await store.read()).tutors.find((tutor) => tutor.applicationRequestId === body.requestId);
        if (previous) { await reply(previous, 200); return; }
        const details = normaliseApplication(body);
        if ((await store.read()).tutors.some((tutor) => tutor.applicationStatus === "pending" && tutor.email === details.email)) {
          json(response, 409, { error: "An application for this email is already awaiting review. Contact the library if you need to update it." });
          return;
        }
        const photo = body.profilePhoto == null ? null : await validatePhoto(body.profilePhoto);
        const resume = await validateResume(body.resume);
        // Validation awaits image/PDF decoding. Recheck shared state before committing.
        const database = (await store.read());
        const repeated = database.tutors.find((tutor) => tutor.applicationRequestId === body.requestId);
        if (repeated) { await reply(repeated, 200); return; }
        if (database.tutors.some((tutor) => tutor.applicationStatus === "pending" && tutor.email === details.email)) {
          json(response, 409, { error: "An application for this email is already awaiting review." });
          return;
        }
        const tutor = {
          ...details, id: `tutor_${crypto.randomUUID()}`, applicationId: crypto.randomUUID(),
          applicationRequestId: body.requestId, applicationStatus: "pending",
          appliedAt: new Date().toISOString(), dateOfBirth: "", address: "",
        };
        const adminEmail = env.TUTOR_APPLICATION_ADMIN_EMAIL ||
          database.users.find((user) => user.role === "admin")?.email;
        if (!validAddress(adminEmail)) {
          json(response, 503, { error: "Applications are temporarily unavailable. Please contact the library." });
          return;
        }
        if (production && !publicOrigin) {
          json(response, 503, { error: "Applications are temporarily unavailable. Please contact the library." });
          return;
        }
        const baseUrl = (env.PUBLIC_BASE_URL ||
          `http://${env.HOST || "127.0.0.1"}:${env.PORT || "4173"}`).replace(/\/$/, "");
        const emails = applicationEmails(tutor, adminEmail, baseUrl);
        const files = saveApplicationFiles(applicationStoragePath, photo, resume);
        tutor.profilePhoto = files.photo;
        tutor.resume = files.resume;
        try {
          await store.update((current) => {
            current.tutors.push(tutor);
            ensureTeacherCodes(current);
            current.mailOutbox.push(...emails);
            addActivity(current, "tutor", "Tutor application received", tutor.name);
          });
        } catch (error) {
          for (const file of Object.values(files).filter(Boolean)) fs.unlinkSync(path.join(applicationStoragePath, file.storedFile));
          throw error;
        }
        await reply(tutor, 201);
        if (!workersStopped) {
          void storageGate.withShared(() => outbox.flush(tutor.applicationId)).catch(() => {});
        }
      } finally { applicationUploads--; }
      return;
    }

    if (method === "POST" && pathname === "/api/auth/google/challenge") {
      await handleGoogleChallenge(request, response);
      return;
    }

    if (method === "POST" && pathname === "/api/auth/google/credential") {
      await handleGoogleCredential(request, response);
      return;
    }

    if (method === "POST" && ["/api/auth/forgot-password", "/api/auth/reset-password"].includes(pathname)) {
      response.setHeader("Referrer-Policy", "no-referrer");
      response.setHeader("X-Robots-Tag", "noindex, nofollow");
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
        json(response, 415, { error: "Send password recovery details as JSON." });
        return;
      }
      const requesting = pathname === "/api/auth/forgot-password";
      verificationRateLimit(request, requesting ? "password-recovery-request" : "password-recovery-reset",
        requesting ? 30 : 60, requesting ? 3600000 : 15 * 60000);
      const body = await readJson(request, 4096);
      const fields = requesting ? ["email"] : ["token", "newPassword", "confirmPassword"];
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          Object.keys(body).some((key) => !fields.includes(key))) {
        json(response, 400, { error: "Send only the listed password recovery details." });
        return;
      }
      if (requesting) {
        const result = await passwordRecovery.request(body.email);
        json(response, 200, { message: result.message });
        // Sending is asynchronous so provider latency cannot reveal which
        // addresses have an account or hold the request open.
        if (options.emailWorker !== false && !workersStopped) {
          void storageGate.withShared(() => outbox.flush()).catch(() => {});
        }
      } else {
        const result = await passwordRecovery.reset(body);
        for (const [key, challenge] of googleChallenges) {
          if (challenge.userId === result.userId) googleChallenges.delete(key);
        }
        passwordChangeAttempts.delete(result.userId);
        await clearSession(request, response);
        json(response, 200, { reset: true, message: result.message });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/auth/login") {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
        json(response, 415, { error: "Send sign-in details as JSON." });
        return;
      }
      // Managed hosts may share one reverse-proxy address across customers.
      // Bound aggregate traffic while limiting each identity independently;
      // client-supplied forwarding headers cannot choose either rate key.
      verificationRateLimit(request, "password-login-network", 1000, 15 * 60000);
      const body = await readJson(request, 4096);
      if (Object.keys(body).some((key) => !["email", "password"].includes(key)) ||
          typeof body.email !== "string" || !validEmail(body.email) ||
          typeof body.password !== "string" || !body.password || body.password.length > 128) {
        json(response, 400, { error: "Enter a valid email address and your password." });
        return;
      }
      verificationRateLimit(request, "password-login-account", 30, 15 * 60000,
        crypto.createHash("sha256").update(cleanEmail(body.email)).digest("hex"));
      const database = (await store.read());
      const user = database.users.find((item) => item.email === cleanEmail(body.email));
      if (!user || !comparePassword(body.password, user)) {
        json(response, 401, { error: "Email or password is incorrect." });
        return;
      }
      if (user.role === "customer" && accountStatus(user) === "pending_deletion") {
        accountUnavailable(response, user);
        return;
      }
      const activeMaintenance = await currentMaintenance();
      if (activeMaintenance.enabled && user.role !== "admin") {
        maintenanceUnavailable(response, activeMaintenance);
        return;
      }
      await createSession(request, response, user);
      json(response, 200, {
        user: safeUser(user),
        subscription: publicSubscription(user.role === "customer" && accountIsActive(user) ? accountSubscription(database, user.id) : null),
        needsAccountReactivation: user.role === "customer" && accountStatus(user) === "deactivated",
      });
      return;
    }

    if (method === "POST" && pathname === "/api/auth/signup") {
      verificationRateLimit(request, "signup", 30);
      const body = await readJson(request);
      const { name, email, password } = requireValid("signup", body);
      let newUser;
      let emailVerification;
      try {
        newUser = await store.update((database) => {
          if (database.users.some((user) => user.email === email)) {
            throw Object.assign(new Error("An account already uses this email."), {
              statusCode: 409,
            });
          }
          const credentials = passwordRecord(password);
          const user = {
            id: `usr_${crypto.randomUUID()}`,
            name,
            email,
            role: "customer",
            ...credentials,
            stripeCustomerId: null,
            createdAt: new Date().toISOString(),
            emailVerificationRequired: true,
          };
          emailVerification = verification.queue(database, user);
          database.users.push(user);
          addActivity(database, "customer", "Customer account created", email);
          return user;
        });
      } catch (error) {
        sendRequestError(response, error);
        return;
      }
      await createSession(request, response, newUser);
      json(response, 201, { user: safeUser(newUser), subscription: null, verification: emailVerification });
      flushSignupEmail(newUser.id);
      return;
    }

    if (method === "POST" && pathname === "/api/auth/verify-email") {
      verificationRateLimit(request, "verify", 60, 15 * 60000);
      const body = await readJson(request);
      if (Object.keys(body).some((key) => key !== "token")) {
        json(response, 400, { error: "Send only the verification token." });
        return;
      }
      await verification.verify(body.token);
      json(response, 200, {
        verified: true, message: "Your email is verified. You can now make purchases.",
        user: safeUser(await sessionUser(request)),
      });
      return;
    }

    if (method === "POST" && pathname === "/api/auth/resend-verification") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      verificationRateLimit(request, "resend", 30);
      const body = await readJson(request);
      if (!await requireUser(request, response, "customer")) return;
      if (Object.keys(body).length) {
        json(response, 400, { error: "Verification emails can only be sent to your signed-in account." });
        return;
      }
      if (!needsEmailVerification(user)) {
        json(response, 200, { message: "Your account can already make purchases.", verification: { required: false } });
        return;
      }
      const result = await verification.resend(user.id);
      json(response, 200, { message: result.message, verification: result });
      flushSignupEmail(user.id);
      return;
    }

    if (method === "POST" && pathname === "/api/auth/logout") {
      await clearSession(request, response);
      json(response, 200, { ok: true });
      return;
    }

    if (pathname === "/api/account/photo" && ["GET", "PUT", "DELETE"].includes(method)) {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      if (method === "GET") {
        const file = user.profilePhoto;
        if (!file || file.type !== "image/png" || !/^[a-f0-9-]{36}\.png$/.test(file.storedFile)) {
          json(response, 404, { error: "Profile photo not found." });
          return;
        }
        const bytes = fs.readFileSync(privateApplicationFile(profilePhotoStoragePath, file));
        response.writeHead(200, {
          "Content-Type": "image/png", "Content-Length": bytes.length,
          "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        });
        response.end(bytes);
        return;
      }
      if (method === "PUT" && !/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
        json(response, 415, { error: "Send the profile photo as JSON." });
        return;
      }
      if (profilePhotoUploads >= 4) {
        json(response, 429, { error: "Photo uploads are busy. Please try again shortly." });
        return;
      }
      profilePhotoUploads++;
      let savedPhoto, previousPhoto, updated;
      try {
        let photo;
        if (method === "PUT") {
          const body = await readJson(request);
          if (Object.keys(body).some((key) => key !== "profilePhoto")) {
            throw Object.assign(new Error("Send only your profile photo."), { statusCode: 400 });
          }
          try { photo = await validatePhoto(body.profilePhoto); }
          catch (error) { error.field = "profilePhoto"; throw error; }
        }
        // Decoding is asynchronous: never commit after sign-out or an account change.
        const current = await requireUser(request, response, "customer");
        if (!current) return;
        if (current.id !== user.id) {
          json(response, 401, { error: "Sign in again to update your photo." });
          return;
        }
        if (photo) savedPhoto = saveApplicationFiles(profilePhotoStoragePath, photo, null).photo;
        updated = await store.update((database) => {
          const account = database.users.find((item) => item.id === user.id && item.role === "customer");
          if (!account) throw Object.assign(new Error("Sign in again to update your photo."), { statusCode: 401 });
          previousPhoto = account.profilePhoto;
          if (savedPhoto) account.profilePhoto = savedPhoto;
          else delete account.profilePhoto;
          return safeUser(account);
        });
      } catch (error) {
        discardProfilePhoto(savedPhoto);
        throw error;
      } finally {
        profilePhotoUploads--;
      }
      discardProfilePhoto(previousPhoto);
      json(response, 200, { user: updated });
      return;
    }

    if (pathname === "/api/account/profile" && ["GET", "PUT"].includes(method)) {
      let user = await requireUser(request, response);
      if (!user) return;
      if (method === "GET") {
        json(response, 200, { user: safeUser(user) });
        return;
      }
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
        json(response, 415, { error: "Send profile details as JSON." });
        return;
      }
      const body = await readJson(request);
      user = await requireUser(request, response);
      if (!user) return;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        json(response, 400, { error: "Enter your profile details." });
        return;
      }
      const details = {
        name: requiredContentText(body.name, "your name", 100),
        ...normalisePrivateDetails(body),
      };
      const updated = await store.update((database) => {
        const account = database.users.find((item) => item.id === user.id);
        if (!account) throw Object.assign(new Error("Sign in again to save your profile."), { statusCode: 401 });
        Object.assign(account, details);
        // Email and role are identity fields, not editable through this form.
        return safeUser(account);
      });
      json(response, 200, { user: updated });
      return;
    }

    if (method === "POST" && pathname === "/api/auth/change-password") {
      if (!await requireUser(request, response)) return;
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) {
        json(response, 415, { error: "Send the password change as JSON." });
        return;
      }
      const body = await readJson(request);
      const user = await requireUser(request, response);
      if (!user) return;
      if (!user.salt || !user.hash) {
        json(response, 400, { error: "This account uses Google sign-in and has no website password." });
        return;
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        json(response, 400, { error: "Enter your current and new passwords." });
        return;
      }
      const now = Date.now();
      const previousAttempts = passwordChangeAttempts.get(user.id);
      if (previousAttempts && previousAttempts.expiresAt <= now) {
        passwordChangeAttempts.delete(user.id);
      } else if (previousAttempts?.failures >= 5) {
        const retrySeconds = Math.ceil((previousAttempts.expiresAt - now) / 1000);
        response.setHeader("Retry-After", String(retrySeconds));
        json(response, 429, { error: "Too many attempts. Please wait 15 minutes before trying again." });
        return;
      }
      const { currentPassword, newPassword, confirmPassword } = body;
      if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 1024) {
        json(response, 400, { error: "Enter your current password." });
        return;
      }
      if (typeof newPassword !== "string" || newPassword.length < 15 || newPassword.length > 128) {
        json(response, 400, { error: "Use a new password between 15 and 128 characters." });
        return;
      }
      if (typeof confirmPassword !== "string" || confirmPassword !== newPassword) {
        json(response, 400, { error: "The new passwords do not match." });
        return;
      }
      let updatedUser;
      try {
        updatedUser = await store.update((database) => {
          const current = database.users.find((item) => item.id === user.id);
          if (!current || !comparePassword(currentPassword, current)) {
            throw Object.assign(new Error("Your current password is incorrect."), {
              statusCode: 403,
              code: "INCORRECT_CURRENT_PASSWORD",
            });
          }
          if (newPassword === currentPassword) {
            throw Object.assign(new Error("Choose a new password different from your current password."), {
              statusCode: 400,
            });
          }
          Object.assign(current, passwordRecord(newPassword), {
            passwordChangedAt: new Date().toISOString(),
          });
          cancelPasswordResetJobs(database, current.id);
          delete current.passwordReset;
          addActivity(database, "security", "Account password changed", current.email);
          return current;
        });
      } catch (error) {
        if (error.code === "INCORRECT_CURRENT_PASSWORD") {
          const attempts = passwordChangeAttempts.get(user.id) || {
            failures: 0,
            expiresAt: now + 15 * 60 * 1000,
          };
          attempts.failures += 1;
          passwordChangeAttempts.set(user.id, attempts);
        }
        if (!error.statusCode) throw error;
        sendRequestError(response, error);
        return;
      }
      passwordChangeAttempts.delete(user.id);
      await revokeCustomerSessions(user.id);
      await createSession(request, response, updatedUser);
      json(response, 200, { ok: true });
      return;
    }

    if (method === "POST" && pathname === "/api/enquiries") {
      const body = await readJson(request);
      const catalogue = (await store.read());
      const allowedSubjects = [...new Set([
        ...catalogue.subjects.filter((subject) => subject.published && subject.status === "available").map((subject) => subject.name),
        ...catalogue.resources.filter((resource) => resource.published).map((resource) => resource.subject),
        ...catalogue.tutors.filter(tuitionProfileIsPublished).flatMap((tutor) => tutor.subjects || []),
        "Other",
      ])];
      const subject = allowedSubjects.find((name) => name.trim().toLowerCase() === body.subject.trim().toLowerCase());
      if (!subject) {
        throw Object.assign(new Error("Choose one of the available subjects, or choose Other."), { statusCode: 400, field: "subject" });
      }
      const enquiry = {
        id: `enq_${crypto.randomUUID()}`,
        name: cleanText(body.name, 100),
        email: cleanEmail(body.email),
        phone: cleanText(body.phone, 30),
        year: cleanText(body.year, 20),
        subject: cleanText(subject, 80),
        time: cleanText(body.time, 160),
        notes: cleanText(body.notes, 1500),
        status: "new",
        createdAt: new Date().toISOString(),
      };
      if (!enquiry.name || !enquiry.email.includes("@") || !enquiry.year || !enquiry.subject) {
        json(response, 400, { error: "Complete the required enquiry details." });
        return;
      }
      await store.update((database) => {
        const matchingTutors = database.tutors.filter((tutor) =>
          tuitionProfileIsPublished(tutor) &&
          (tutor.subjects || []).some((name) => name.trim().toLowerCase() === enquiry.subject.toLowerCase()));
        const tutorId = String(body.tutorId || "").trim();
        const selectedTutor = matchingTutors.find((tutor) => tutor.id === tutorId);
        if ((tutorId && !selectedTutor) || (matchingTutors.length && !selectedTutor)) {
          throw Object.assign(new Error("Choose a tutor whose profile is available for this subject."), { statusCode: 400, field: "tutorId" });
        }
        if (selectedTutor) {
          enquiry.tutorId = selectedTutor.id;
          enquiry.tutorName = selectedTutor.name;
        }
        database.enquiries.unshift(enquiry);
        addActivity(database, "enquiry", "New tuition enquiry", `${enquiry.subject} · ${enquiry.name}`);
      });
      json(response, 201, { enquiry });
      return;
    }

    if (method === "GET" && pathname === "/api/account/subscription") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      const database = (await store.read());
      json(response, 200, {
        subscriptionsEnabled: database.subscriptionsEnabled,
        subscription: publicSubscription(accountSubscription(database, user.id)),
        checkout: publicCheckout(database, user.id),
        chapters: chapterAccount(database, user.id, publicResource),
      });
      return;
    }

    const materialContentMatch = pathname.match(/^\/api\/materials\/(\d+)\/content$/);
    if (method === "GET" && materialContentMatch) {
      // Legacy text is never a public sample or a bypass around the PDF page limit.
      const access = await materialAccess(request, response, materialContentMatch[1]);
      if (!access) return;
      const resource = access.resource;
      json(response, 200, {
        id: resource.id,
        content: resource.content || "",
        hasPrivateSource: Boolean(resource.storedFile),
      });
      return;
    }

    const pdfMatch = pathname.match(/^\/api\/materials\/(\d+)\/(viewer|pages\/(\d+))$/);
    if (method === "GET" && pdfMatch) {
      const access = await materialAccess(request, response, pdfMatch[1], { allowPreview: true });
      if (!access) return;
      if (!access.resource.storedFile) {
        json(response, 404, { error: "A PDF has not been uploaded for this material yet. Contact the library." });
        return;
      }
      const pageNumber = pdfMatch[3] ? Number(pdfMatch[3]) : null;
      if (pdfRenders >= 2) {
        json(response, 429, { error: "The PDF viewer is busy. Please try again shortly." }, { "Retry-After": "2" });
        return;
      }
      pdfRenders++;
      try {
        let result;
        if (pdfMatch[2] === "viewer") {
          const totalPageCount = await pdfPageCount(store.storagePath, access.resource);
          result = {
            id: access.resource.id,
            pageCount: totalPageCount,
            totalPageCount,
            printPageCount: access.preview ? Math.min(SAMPLE_PAGE_LIMIT, totalPageCount) : totalPageCount,
            previewPolicy: access.preview ? SAMPLE_PREVIEW_POLICY : null,
            currentPeriodEnd: access.preview || access.purchased ? null : access.subscription.currentPeriodEnd,
            purchased: Boolean(access.purchased),
            requiredPlanName: access.resource.stage === "KS3" ? "KS3 Library" : "KS4 IGCSE",
            subscriptionsEnabled: (await store.read()).subscriptionsEnabled,
            individualPurchaseAvailable: access.resource.chapterEnabled === true &&
              access.resource.published && materialSubjectEnabled((await store.read()).materialSubjects, access.resource),
          };
        } else {
          result = await renderMaterialPage(store.storagePath, access.resource, pageNumber,
            access.user?.role === "customer" ? access.user.email : null, { preview: access.preview });
        }
        result.accessMode = access.preview ? "sample" : "full";
        // Parsing is asynchronous: check access and file identity again before disclosure.
        const fresh = await materialAccess(request, response, pdfMatch[1], { allowPreview: true });
        if (!fresh) return;
        if (fresh.resource.storedFile !== access.resource.storedFile || fresh.preview !== access.preview ||
            fresh.user?.id !== access.user?.id) {
          json(response, 409, { error: "The PDF or your access has changed. Close the viewer and open it again." });
          return;
        }
        response.setHeader("X-Content-Type-Options", "nosniff");
        json(response, 200, result);
      } finally {
        pdfRenders--;
      }
      return;
    }

    const removePdfMatch = pathname.match(/^\/api\/(admin|staff)\/materials\/(\d+)\/pdf$/);
    if (method === "DELETE" && removePdfMatch) {
      const user = await requireUser(request, response, removePdfMatch[1] === "admin" ? "admin" : undefined);
      if (!user) return;
      if (!["admin", "tutor"].includes(user.role)) {
        json(response, 403, { error: "Tutor or owner access is required." });
        return;
      }
      await removeMaterialPdf(response, user, Number(removePdfMatch[2]));
      return;
    }

    const staffMatch = pathname.match(/^\/api\/staff\/materials(?:\/(\d+))?$/);
    if (staffMatch) {
      const user = await requireUser(request, response);
      if (!user) return;
      if (!["admin", "tutor"].includes(user.role)) {
        json(response, 403, { error: "Tutor access is required." });
        return;
      }
      if (method === "GET" && !staffMatch[1]) {
        json(response, 200, {
          resources: (await store.read()).resources.filter((item) => user.role === "admin" || item.createdBy === user.id),
        });
        return;
      }
      if ((method === "POST" && !staffMatch[1]) || (method === "PUT" && staffMatch[1])) {
        await writeMaterial(request, response, user, Number(staffMatch[1]) || null);
        return;
      }
    }

    if (method === "POST" && pathname === "/api/staging/activate-subscription") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      if (!requireVerifiedCustomer(response, user)) return;
      if (!allowStagingActivation) {
        json(response, 403, { error: "Payment confirmation is required to activate a subscription." });
        return;
      }
      const body = await readJson(request);
      if (!await requireUser(request, response, "customer")) return;
      if (!await requireSubscriptionSales(response)) return;
      const planId = cleanId(body.planId);
      const billing = body.billing;
      let subscription;
      try {
        subscription = await store.update((database) => {
          const current = database.users.find((item) => item.id === user.id && item.role === "customer");
          if (!current || !accountIsActive(current)) {
            throw Object.assign(new Error("Sign in to an active account before subscribing."), { statusCode: 403 });
          }
          if (!database.plans.some((plan) => plan.id === planId && plan.published)) {
            throw Object.assign(new Error("Choose an available subscription plan."), {
              statusCode: 400,
            });
          }
          database.subscriptions
            .filter((item) => item.userId === user.id && item.status !== "cancelled")
            .forEach((item) => {
              item.status = "cancelled";
            });
          const created = {
            id: `sub_${crypto.randomUUID()}`,
            userId: user.id,
            planId,
            billing,
            provider: "staging",
            status: "active",
            currentPeriodEnd: nextBillingDate(billing),
            cancelAtPeriodEnd: false,
            createdAt: new Date().toISOString(),
          };
          database.subscriptions.push(created);
          addActivity(database, "subscription", "Staging subscription activated", `${planId} · ${user.email}`);
          return created;
        });
      } catch (error) {
        sendRequestError(response, error);
        return;
      }
      json(response, 201, { subscription: publicSubscription(subscription) });
      return;
    }

    if (method === "POST" && pathname === "/api/account/cancel") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      const currentDatabase = (await store.read());
      const currentSubscription = activeSubscription(currentDatabase, user.id);
      if (!currentSubscription) {
        json(response, 404, { error: "No active subscription was found." });
        return;
      }
      if (currentSubscription.provider === "stripe" && currentSubscription.stripeSubscriptionId) {
        await payments.cancel(currentSubscription.stripeSubscriptionId);
      }
      const subscription = await store.update((database) => {
        const current = activeSubscription(database, user.id);
        if (!current) return null;
        current.cancelAtPeriodEnd = true;
        addActivity(database, "subscription", "Subscription cancellation scheduled", user.email);
        return current;
      });
      if (!subscription) {
        json(response, 404, { error: "No active subscription was found." });
        return;
      }
      json(response, 200, { subscription: publicSubscription(subscription) });
      return;
    }

    if (pathname === "/api/account/invoices" && method === "GET") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      json(response, 200, { invoices: accountInvoices((await store.read()), user.id).map(invoiceSummary) });
      return;
    }

    const invoiceMatch = pathname.match(/^\/api\/account\/invoices\/(in_[a-zA-Z0-9_]{1,250})$/);
    if (invoiceMatch && method === "GET") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      const invoice = accountInvoices((await store.read()), user.id).find((item) => item.id === invoiceMatch[1]);
      if (!invoice) {
        json(response, 404, { error: "This invoice was not found in your account." });
        return;
      }
      const { userId, stripeSubscriptionId, ...details } = invoice;
      json(response, 200, { invoice: details });
      return;
    }

    if (pathname === "/api/account/invoices/sync" && method === "POST") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      // The caller cannot choose a different Stripe customer or invoice owner.
      const body = await readJson(request);
      if (!await requireUser(request, response, "customer")) return;
      if (Object.keys(body).length) {
        json(response, 400, { error: "Invoice refresh does not accept customer details." });
        return;
      }
      if (invoiceSyncs.has(user.id)) {
        json(response, 429, { error: "Your invoices are already being refreshed." });
        return;
      }
      if (!user.stripeCustomerId || !payments.settings.configured) {
        json(response, 200, { invoices: accountInvoices((await store.read()), user.id).map(invoiceSummary) });
        return;
      }
      invoiceSyncs.add(user.id);
      try {
        const history = await payments.invoiceHistory(user.stripeCustomerId);
        await store.update((database) => {
          for (const { invoice, subscription } of history) {
            if (subscription.metadata?.userId === user.id) savePaidInvoice(database, invoice, subscription);
          }
        });
        if (!await requireUser(request, response, "customer")) return;
        json(response, 200, { invoices: accountInvoices((await store.read()), user.id).map(invoiceSummary) });
      } finally {
        invoiceSyncs.delete(user.id);
      }
      return;
    }

    if (method === "POST" && pathname === "/api/payments/create-checkout-session") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      if (!requireVerifiedCustomer(response, user)) return;
      const body = await readJson(request);
      if (!await requireUser(request, response, "customer")) return;
      if (!await requireSubscriptionSales(response)) return;
      const planId = cleanId(body.planId);
      const billing = body.billing;
      const database = (await store.read());
      const plan = database.plans.find((plan) => plan.id === planId && plan.published);
      if (!plan) {
        json(response, 400, { error: "Choose an available subscription plan." });
        return;
      }
      if (ongoingStripeSubscription(database, user.id) || activeSubscription(database, user.id)) {
        json(response, 409, { error: "You already have a subscription. Open Plans and choose Manage subscription instead of paying again." });
        return;
      }
      if (checkoutLocks.has(user.id)) {
        json(response, 409, { error: "Your checkout is already being checked. Please wait a moment." });
        return;
      }
      checkoutLocks.add(user.id);
      try {
        let attempt = pendingCheckout((await store.read()), user.id);
        let openSession = null;
        if (attempt?.sessionId) {
          const session = await payments.checkoutSession(attempt.sessionId, user.id);
          await store.update((data) => {
            const saved = data.checkoutAttempts.find((item) => item.id === attempt.id);
            if (saved.status !== "fulfilled") saved.status = session.status;
          });
          if (session.status === "complete") {
            json(response, 409, { error: "Your checkout is complete. We are waiting for payment confirmation. Please do not pay again." });
            return;
          }
          if (session.status === "expired") attempt = null;
          else openSession = session;
        }
        if (await payments.hasOngoingSubscription(user.stripeCustomerId)) {
          json(response, 409, { error: "You already have a Stripe subscription. Manage your subscription while payment confirmation reaches the website." });
          return;
        }
        // A verified webhook may have arrived while the Stripe read was pending.
        const latest = (await store.read());
        if (!await requireUser(request, response, "customer")) return;
        if (!await requireSubscriptionSales(response)) return;
        if (ongoingStripeSubscription(latest, user.id) || activeSubscription(latest, user.id)) {
          json(response, 409, { error: "Your subscription has been confirmed. Open My Library instead of paying again." });
          return;
        }
        if (attempt && (attempt.planId !== planId || attempt.billing !== billing)) {
          json(response, 409, { error: "You already started a checkout. Return to Plans to continue or cancel it before choosing another plan." });
          return;
        }
        if (openSession) {
          json(response, 200, { url: openSession.url });
          return;
        }
        if (attempt && !attempt.sessionId && Date.now() - new Date(attempt.createdAt).getTime() > 23 * 3600000) {
          json(response, 409, { error: "Your earlier checkout could not be confirmed. Contact the owner before trying another payment." });
          return;
        }
        if (!attempt) {
          const currentPlan = latest.plans.find((item) => item.id === planId && item.published);
          if (!currentPlan) {
            json(response, 409, { error: "This plan is no longer available. Refresh Plans and choose another." });
            return;
          }
          attempt = {
            id: crypto.randomUUID(), userId: user.id, planId, billing, status: "creating",
            plan: { id: currentPlan.id, name: currentPlan.name,
              [billing]: billing === "annual" ? annualPrice(currentPlan.monthly, latest.annualDiscountPercent) : currentPlan[billing] },
            customer: { id: user.id, email: user.email, ...(user.stripeCustomerId ? { stripeCustomerId: user.stripeCustomerId } : {}) },
            createdAt: new Date().toISOString(),
          };
          await store.update((data) => { data.checkoutAttempts.push(attempt); });
        }
        // Retry the same stored request after a timeout; never create a second checkout.
        const session = await payments.checkout(attempt.customer, attempt.plan, attempt.billing, `checkout-${attempt.id}`);
        await store.update((data) => {
          const saved = data.checkoutAttempts.find((item) => item.id === attempt.id);
          Object.assign(saved, {
            sessionId: session.sessionId, expiresAt: session.expiresAt,
            status: ["fulfilled", "complete"].includes(saved.status) ? saved.status : "open",
          });
        });
        if (!await requireSubscriptionSales(response)) return;
        if (!await requireUser(request, response, "customer")) return;
        json(response, 200, { url: session.url });
      } finally {
        checkoutLocks.delete(user.id);
        void storageGate.withShared(() => completeAccountClosure(user.id)).catch(() => {
          console.error("Pending customer subscription cancellation will retry.");
        });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/payments/cancel-checkout-session") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      const body = await readJson(request);
      if (Object.keys(body).length) {
        json(response, 400, { error: "Checkout cancellation does not accept customer or session details." });
        return;
      }
      if (checkoutLocks.has(user.id)) {
        json(response, 409, { error: "Your checkout is already being checked. Please wait a moment." });
        return;
      }
      checkoutLocks.add(user.id);
      try {
        const attempt = pendingCheckout((await store.read()), user.id);
        if (attempt) {
          if (!attempt.sessionId && (await store.read()).subscriptionsEnabled !== true) {
            json(response, 409, { error: "Contact the owner to check this earlier subscription checkout before cancelling it." });
            return;
          }
          if (!attempt.sessionId && Date.now() - new Date(attempt.createdAt).getTime() > 23 * 3600000) {
            json(response, 409, { error: "Your earlier checkout needs to be checked by the owner before cancellation." });
            return;
          }
          // Recover a timed-out create with its original idempotency key before cancelling.
          const sessionId = attempt.sessionId || (await payments.checkout(
            attempt.customer, attempt.plan, attempt.billing, `checkout-${attempt.id}`,
          )).sessionId;
          const session = await payments.checkoutSession(sessionId, user.id);
          if (session.status === "complete") {
            json(response, 409, { error: "Your checkout is complete and cannot be cancelled here. Wait for payment confirmation; do not pay again." });
            return;
          }
          if (session.status === "open") await payments.expireCheckout(sessionId);
          await store.update((data) => { Object.assign(data.checkoutAttempts.find((item) => item.id === attempt.id), { sessionId, status: "expired" }); });
        }
        json(response, 200, { cancelled: true });
      } finally {
        checkoutLocks.delete(user.id);
        void storageGate.withShared(() => completeAccountClosure(user.id)).catch(() => {
          console.error("Pending customer subscription cancellation will retry.");
        });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/billing/create-portal-session") {
      const user = await requireUser(request, response, "customer");
      if (!user) return;
      if (!user.stripeCustomerId) {
        json(response, 409, { error: "This account is not linked to Stripe yet." });
        return;
      }
      const portal = await payments.portal(user.stripeCustomerId);
      if (!await requireUser(request, response, "customer")) return;
      json(response, 200, { url: portal.url });
      return;
    }

    if (pathname.startsWith("/api/admin/")) {
      const admin = await requireUser(request, response, "admin");
      if (!admin) return;

      if (pathname === "/api/admin/email-template" && method === "GET") {
        json(response, 200, await verification.info());
        return;
      }
      if (pathname === "/api/admin/email-template" && method === "PUT") {
        const template = await verification.save(await readJson(request));
        json(response, 200, { template });
        return;
      }
      if (pathname === "/api/admin/email-template/preview" && method === "POST") {
        json(response, 200, verification.preview(await readJson(request),
          url.searchParams.has("mode") ? url.searchParams.get("mode") : undefined));
        return;
      }
      if (pathname === "/api/admin/email-template/test" && method === "POST") {
        const result = await verification.sendTest(admin.id, await readJson(request));
        json(response, result.status === "sending" ? 202 : 200, result);
        return;
      }
      const websitePageMatch = pathname.match(/^\/api\/admin\/pages\/([a-z-]+)$/);
      if (method === "PUT" && websitePageMatch) {
        const page = websitePageMatch[1];
        const content = normaliseWebsitePage(page, await readJson(request));
        await store.update((database) => {
          const currentAdmin = sessionUserFromDatabase(request, database);
          if (!currentAdmin || currentAdmin.id !== admin.id || currentAdmin.role !== "admin") {
            throw Object.assign(new Error("Admin sign-in is required."), { statusCode: 401 });
          }
          database.websitePages[page] = content;
          addActivity(database, "website-page", "Website page updated", page);
        });
        json(response, 200, { page, content });
        return;
      }
      if (method === "PUT" && pathname === "/api/admin/maintenance") {
        const body = await readJson(request);
        const saved = await store.update((database) => {
          const settings = maintenanceSettings(body, database.maintenance, maintenanceNow());
          database.maintenance = settings;
          addActivity(database, "maintenance", settings.enabled ? "Maintenance settings saved (on)" : "Maintenance settings saved (off)", admin.email);
          return settings;
        });
        json(response, 200, { maintenance: publicMaintenance(saved, maintenanceNow()) });
        return;
      }
      if (method === "GET" && pathname === "/api/admin/maintenance/preview") {
        sendMaintenancePage(request, response, await currentMaintenance(), true);
        return;
      }
      if (method === "GET" && pathname === "/api/admin/data") {
        const database = (await store.read());
        const customers = database.users
          .filter((user) => user.role === "customer")
          .map((user) => ({
            ...safeUser(user),
            createdAt: user.createdAt,
            subscription: accountIsActive(user) ? publicSubscription(activeSubscription(database, user.id)) : null,
          }));
        const active = database.subscriptions.filter((item) =>
          database.users.some((user) => user.id === item.userId && accountIsActive(user)) &&
          ["active", "trialing", "past_due"].includes(item.status) &&
          new Date(item.currentPeriodEnd).getTime() > Date.now(),
        );
        const mrr = active.reduce((total, subscription) => {
          const plan = database.plans.find((item) => item.id === subscription.planId);
          if (!plan) return total;
          return total + (subscription.billing === "annual" ? plan.annual / 12 : plan.monthly);
        }, 0);
        json(response, 200, {
          maintenance: await currentMaintenance(),
          emailTemplate: (await verification.info()).template,
          emailDelivery: verification.delivery(),
          homepage: database.homepage,
          websitePages: publicWebsitePages(database),
          subscriptionsEnabled: database.subscriptionsEnabled,
          annualDiscountPercent: database.annualDiscountPercent,
          tuitionTextFormats: publicTuitionFormats(database),
          subjects: database.subjects,
          materialSubjects: database.materialSubjects,
          tutors: database.tutors.map((tutor) => ({
            ...tutor,
            loginAccount: safeUser(database.users.find((user) =>
              user.tutorId === tutor.id)),
          })),
          applicationEmailConfigured: mailer.configured,
          enquiryEmailConfigured: mailer.configured,
          applicationEmails: Object.fromEntries(database.tutors.filter((tutor) => tutor.applicationId)
            .map((tutor) => [tutor.applicationId, mailSummary(database, tutor.applicationId)])),
          plans: database.plans,
          commissions: commissionData(database),
          resources: database.resources,
          enquiries: database.enquiries,
          customers,
          activity: database.activity.slice(0, 20),
          metrics: {
            activeSubscriptions: active.length,
            monthlyRecurringRevenue: Math.round(mrr),
            publishedMaterials: database.resources.filter((item) => item.published).length,
            openEnquiries: database.enquiries.filter((item) =>
              ["new", "contacted"].includes(item.status),
            ).length,
          },
        });
        return;
      }

      if (method === "GET" && ["/api/admin/commissions/report", "/api/admin/commissions/export"].includes(pathname)) {
        const report = commissionReport((await store.read()), url.searchParams);
        if (pathname.endsWith("/export")) {
          response.writeHead(200, {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="commission-report-${report.filters.start}-${report.filters.end}.csv"`,
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
          });
          response.end(reportCsv(report));
        } else json(response, 200, report);
        return;
      }
      const commissionTeacherMatch = pathname.match(/^\/api\/admin\/commissions\/teachers\/([a-zA-Z0-9_-]+)$/);
      const commissionPackageMatch = pathname.match(/^\/api\/admin\/commissions\/packages(?:\/([a-zA-Z0-9_-]+))?$/);
      const commissionVoidMatch = pathname.match(/^\/api\/admin\/commissions\/sales\/([a-zA-Z0-9_-]+)\/void$/);
      if ((method === "PUT" && commissionTeacherMatch) ||
          (commissionPackageMatch && ((method === "POST" && !commissionPackageMatch[1]) ||
            (method === "PUT" && commissionPackageMatch[1]))) ||
          (method === "POST" && (pathname === "/api/admin/commissions/sales" || commissionVoidMatch))) {
        const body = await readJson(request);
        const result = await store.update((database) => {
          const currentAdmin = sessionUserFromDatabase(request, database);
          if (!currentAdmin || currentAdmin.id !== admin.id || currentAdmin.role !== "admin") {
            throw Object.assign(new Error("Owner sign-in is required."), { statusCode: 401 });
          }
          if (commissionTeacherMatch) {
            const teacher = saveTeacherFee(database, commissionTeacherMatch[1], body);
            addActivity(database, "commission", "Teacher preparation fee saved", teacher.code);
            return { teacher };
          }
          if (commissionPackageMatch) {
            const pack = savePackage(database, body, commissionPackageMatch[1]);
            addActivity(database, "commission", "Commission package saved", pack.name);
            return { package: pack };
          }
          if (commissionVoidMatch) {
            const sale = voidSale(database, commissionVoidMatch[1], body, admin.id);
            addActivity(database, "commission", "Commission sale voided", sale.reference);
            return { sale };
          }
          const saved = recordSale(database, body, admin.id);
          if (saved.created) addActivity(database, "commission", "Package sale recorded", saved.sale.reference);
          return saved;
        });
        json(response, method === "POST" && (result.created || (result.package && !commissionPackageMatch[1])) ? 201 : 200, result);
        return;
      }

      const applicationFileMatch = pathname.match(/^\/api\/admin\/tutors\/([a-zA-Z0-9_-]+)\/files\/(photo|resume)$/);
      if (method === "GET" && applicationFileMatch) {
        const tutor = (await store.read()).tutors.find((item) => item.id === applicationFileMatch[1]);
        const file = tutor?.[applicationFileMatch[2] === "photo" ? "profilePhoto" : "resume"];
        const bytes = fs.readFileSync(privateApplicationFile(applicationStoragePath, file));
        response.writeHead(200, {
          "Content-Type": file.type,
          "Content-Disposition": `${applicationFileMatch[2] === "photo" ? "inline" : "attachment"}; filename="application${path.extname(file.storedFile)}"`,
          "Content-Length": bytes.length,
          "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        });
        response.end(bytes);
        return;
      }

      const applicationMatch = pathname.match(/^\/api\/admin\/tutors\/([a-zA-Z0-9_-]+)\/application$/);
      if (method === "PUT" && applicationMatch) {
        const body = await readJson(request);
        if (!["approved", "declined"].includes(body.status)) {
          json(response, 400, { error: "Choose Approve or Decline." });
          return;
        }
        const tutor = await store.update((database) => {
          const current = database.tutors.find((item) => item.id === applicationMatch[1] && item.applicationId);
          if (!current) throw Object.assign(new Error("Application not found."), { statusCode: 404 });
          if (current.applicationStatus !== "pending") {
            throw Object.assign(new Error("This application has already been reviewed."), { statusCode: 409 });
          }
          current.applicationStatus = body.status;
          current.reviewedAt = new Date().toISOString();
          current.reviewedBy = admin.id;
          addActivity(database, "tutor", `Tutor application ${body.status}`, current.name);
          return current;
        });
        json(response, 200, { tutor });
        return;
      }

      const applicationRetryMatch = pathname.match(/^\/api\/admin\/tutors\/([a-zA-Z0-9_-]+)\/retry-emails$/);
      if (method === "POST" && applicationRetryMatch) {
        const tutor = (await store.read()).tutors.find((item) => item.id === applicationRetryMatch[1] && item.applicationId);
        if (!tutor) { json(response, 404, { error: "Application not found." }); return; }
        if (!mailer.configured) {
          json(response, 503, { error: "Add your email settings to the private .env file and restart the server first." });
          return;
        }
        await outbox.flush(tutor.applicationId, true);
        json(response, 200, { emails: mailSummary((await store.read()), tutor.applicationId) });
        return;
      }

      const tutorLoginMatch = pathname.match(/^\/api\/admin\/tutors\/([a-zA-Z0-9_-]+)\/login$/);
      if (method === "POST" && tutorLoginMatch) {
        const body = await readJson(request);
        const email = cleanEmail(body.email);
        const password = body.password;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            typeof password !== "string" || password.length < 15 || password.length > 128) {
          json(response, 400, { error: "Enter a valid email and an initial password of 15–128 characters." });
          return;
        }
        const user = await store.update((database) => {
          const tutor = database.tutors.find((item) => item.id === tutorLoginMatch[1]);
          if (!tutor) throw Object.assign(new Error("Tutor not found."), { statusCode: 404 });
          if (tutor.applicationId && tutor.applicationStatus !== "approved") {
            throw Object.assign(new Error("Approve this application before creating a tutor login."), { statusCode: 409 });
          }
          if (database.users.some((item) => item.tutorId === tutor.id || item.email === email)) {
            throw Object.assign(new Error("A login already exists for this tutor or email."), { statusCode: 409 });
          }
          const created = {
            id: `usr_${crypto.randomUUID()}`, tutorId: tutor.id, role: "tutor",
            name: tutor.name, email, ...passwordRecord(password), stripeCustomerId: null,
            dateOfBirth: tutor.dateOfBirth || "", address: tutor.address || "", mobileNumber: tutor.mobileNumber || "",
            createdAt: new Date().toISOString(),
          };
          database.users.push(created);
          addActivity(database, "tutor", "Tutor login created", email);
          return safeUser(created);
        });
        json(response, 201, { user });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/tuition-formatting") {
        const body = await readJson(request);
        if (!await requireUser(request, response, "admin")) return;
        const { formats } = requireValid("tuitionFormatting", body);
        await store.update((database) => {
          database.tuitionTextFormats = formats;
          addActivity(database, "tutor", "About the Tutor formatting updated");
        });
        json(response, 200, { formats });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/homepage") {
        const body = await readJson(request);
        const homepage = {
          headline: requiredContentText(body.headline, "a homepage headline", 140),
          intro: requiredContentText(body.intro, "a homepage introduction", 500),
          bookCoverText: body.bookCoverText === undefined
            ? undefined
            : normaliseBookCoverText(body.bookCoverText),
          subjectsHeading: requiredContentText(body.subjectsHeading, "a subject section heading", 100),
          subjectsIntro: requiredContentText(body.subjectsIntro, "a subject section introduction", 300),
        };
        await store.update((database) => {
          homepage.bookCoverText ??= database.homepage.bookCoverText ?? defaultHomepage().bookCoverText;
          database.homepage = homepage;
          addActivity(database, "homepage", "Homepage text updated", homepage.headline);
        });
        json(response, 200, { homepage });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/tutors") {
        await saveTutorDetails(request, response, admin);
        return;
      }

      const tutorMatch = pathname.match(/^\/api\/admin\/tutors\/([a-zA-Z0-9_-]+)$/);
      if (method === "PUT" && tutorMatch) {
        await saveTutorDetails(request, response, admin, tutorMatch[1]);
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/subjects/order") {
        const body = await readJson(request);
        if (
          !Array.isArray(body.ids) ||
          body.ids.some((id) => typeof id !== "string") ||
          new Set(body.ids).size !== body.ids.length
        ) {
          json(response, 400, { error: "Provide each subject once in the new order." });
          return;
        }
        const subjects = await store.update((database) => {
          if (
            body.ids.length !== database.subjects.length ||
            body.ids.some((id) => !database.subjects.some((subject) => subject.id === id))
          ) {
            throw Object.assign(new Error("The subject list changed. Refresh data and try again."), {
              statusCode: 409,
            });
          }
          database.subjects = body.ids.map((id) =>
            database.subjects.find((subject) => subject.id === id),
          );
          addActivity(database, "subject", "Homepage subjects reordered");
          return database.subjects;
        });
        json(response, 200, { subjects });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/material-subject-groups") {
        const body = normaliseMaterialSubjectGroup(await readJson(request));
        const materialSubjects = await store.update((database) => {
          const previousIds = database.materialSubjects
            .filter((subject) => subject.enabledYears[body.year]).map((subject) => subject.id).sort();
          if (JSON.stringify(previousIds) !== JSON.stringify([...body.baseIds].sort())) {
            throw Object.assign(new Error("This year's subjects changed elsewhere. Refresh data, discard this draft and try again."), { statusCode: 409 });
          }
          const selected = body.subjects.map((item) => {
            let subject = findMaterialSubject(database.materialSubjects, item.name);
            if (subject) {
              if (item.code && item.code !== subject.code) {
                throw Object.assign(new Error(`Use the saved syllabus code for ${subject.name}: ${subject.code || "leave it blank"}.`), { statusCode: 400 });
              }
            } else {
              subject = {
                id: `material-subject_${crypto.randomUUID()}`, name: item.name, code: item.code,
                enabled: { KS3: false, KS4: false },
                enabledYears: Object.fromEntries(materialYears().map((year) => [year, false])),
              };
              database.materialSubjects.push(subject);
            }
            return subject.id;
          });
          if (new Set(selected).size !== selected.length) {
            throw Object.assign(new Error("Add each subject only once, including its syllabus-code label."), { statusCode: 400 });
          }
          for (const subject of database.materialSubjects) {
            subject.enabledYears[body.year] = selected.includes(subject.id);
            subject.enabled[body.stage] = materialYears(body.stage).some((year) => subject.enabledYears[year]);
          }
          addActivity(database, "subject", "Materials subjects saved",
            `${body.stage} · ${body.year} · ${selected.length} subjects`);
          return database.materialSubjects;
        });
        json(response, 200, { materialSubjects });
        return;
      }

      const materialSubjectMatch = pathname.match(/^\/api\/admin\/material-subjects\/([a-zA-Z0-9_-]+)$/);
      if (method === "PUT" && materialSubjectMatch) {
        const body = await readJson(request);
        if (Object.keys(body).some((key) => !["stage", "year", "enabled"].includes(key))) {
          throw Object.assign(new Error("Only change the key stage, year group and subject availability."), { statusCode: 400 });
        }
        Object.assign(body, requireValid("materialSubject", body));
        if (Object.hasOwn(body, "year") && !materialYears(body.stage).includes(body.year)) {
          throw Object.assign(new Error("Choose a year group that belongs to the selected key stage."), { statusCode: 400 });
        }
        const currentUser = await requireUser(request, response, "admin");
        if (!currentUser || currentUser.id !== admin.id) return;
        const subject = await store.update((database) => {
          const current = database.materialSubjects.find((item) => item.id === materialSubjectMatch[1]);
          if (!current) throw Object.assign(new Error("Material subject not found."), { statusCode: 404 });
          // Requests from the older stage-only interface still update that whole stage.
          const years = body.year ? [body.year] : materialYears(body.stage);
          if (years.some((year) => current.enabledYears[year] !== body.enabled)) {
            for (const year of years) current.enabledYears[year] = body.enabled;
            current.enabled[body.stage] = materialYears(body.stage).some((year) => current.enabledYears[year]);
            addActivity(database, "subject", "Materials subject availability updated",
              `${body.stage}${body.year ? ` · ${body.year}` : ""} · ${current.name} · ${body.enabled ? "Enabled" : "Disabled"}`);
          }
          return current;
        });
        json(response, 200, { subject });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/subjects") {
        const body = await readJson(request);
        const subject = normaliseSubject(body, `subject_${crypto.randomUUID()}`);
        await store.update((database) => {
          ensureUniqueSubject(database, subject);
          database.subjects.push(subject);
          syncMaterialSubjects(database);
          addActivity(database, "subject", "Homepage subject added", subject.name);
        });
        json(response, 201, { subject });
        return;
      }

      const subjectMatch = pathname.match(/^\/api\/admin\/subjects\/([a-zA-Z0-9_-]+)$/);
      if (method === "PUT" && subjectMatch) {
        const body = await readJson(request);
        const subject = await store.update((database) => {
          const index = database.subjects.findIndex((item) => item.id === subjectMatch[1]);
          if (index === -1) return null;
          const updated = normaliseSubject(
            { ...database.subjects[index], ...body },
            subjectMatch[1],
          );
          ensureUniqueSubject(database, updated);
          database.subjects[index] = updated;
          syncMaterialSubjects(database);
          addActivity(database, "subject", "Homepage subject updated", updated.name);
          return updated;
        });
        if (!subject) {
          json(response, 404, { error: "Subject not found." });
          return;
        }
        json(response, 200, { subject });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/subscription-sales") {
        const body = await readJson(request);
        if (Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") {
          json(response, 400, { error: "Choose whether subscriptions are enabled." });
          return;
        }
        await store.update((database) => {
          const currentAdmin = sessionUserFromDatabase(request, database);
          if (!currentAdmin || currentAdmin.id !== admin.id || currentAdmin.role !== "admin") {
            throw Object.assign(new Error("Owner sign-in is required."), { statusCode: 401 });
          }
          database.subscriptionsEnabled = body.enabled;
          addActivity(database, "plan", body.enabled ? "Subscription sales enabled" : "Subscription sales paused",
            "Existing paid access, subscriptions, purchases and invoices are unchanged.");
        });
        json(response, 200, { subscriptionsEnabled: body.enabled });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/annual-discount") {
        const body = await readJson(request);
        const { percent } = requireValid("annualDiscount", body);
        const updated = await store.update((database) => {
          const currentAdmin = sessionUserFromDatabase(request, database);
          if (!currentAdmin || currentAdmin.id !== admin.id || currentAdmin.role !== "admin") {
            throw Object.assign(new Error("Owner sign-in is required."), { statusCode: 401 });
          }
          for (const plan of database.plans) plan.annual = annualPrice(plan.monthly, percent);
          database.annualDiscountPercent = percent;
          addActivity(database, "plan", "Annual discount saved", `${percent}%`);
          return { annualDiscountPercent: percent, plans: database.plans };
        });
        json(response, 200, updated);
        return;
      }

      if (method === "POST" && pathname === "/api/admin/plans") {
        const body = await readJson(request);
        const plan = { features: [], featured: false, published: false, ...requireValid("plan", body) };
        try {
          await store.update((database) => {
            if (database.plans.some((item) => item.id === plan.id)) {
              throw Object.assign(new Error("A plan already uses this ID."), { statusCode: 409 });
            }
            plan.annual = annualPrice(plan.monthly, database.annualDiscountPercent);
            database.plans.push(plan);
            addActivity(database, "plan", "Subscription plan created", plan.name);
          });
        } catch (error) {
          sendRequestError(response, error);
          return;
        }
        json(response, 201, { plan });
        return;
      }

      const planMatch = pathname.match(/^\/api\/admin\/plans\/([a-zA-Z0-9_-]+)$/);
      if (method === "PUT" && planMatch) {
        const body = await readJson(request);
        const plan = await store.update((database) => {
          const current = database.plans.find((item) => item.id === planMatch[1]);
          if (!current) return null;
          if (body.id !== undefined && body.id !== current.id) {
            throw Object.assign(new Error("The plan ID cannot be changed. Edit the plan name instead."), { statusCode: 400, field: "id" });
          }
          Object.assign(current, requireValid("plan", { ...current, ...body, id: current.id }));
          current.annual = annualPrice(current.monthly, database.annualDiscountPercent);
          addActivity(database, "plan", "Subscription plan updated", current.name);
          return current;
        });
        if (!plan) {
          json(response, 404, { error: "Plan not found." });
          return;
        }
        json(response, 200, { plan });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/material-publication") {
        const body = normaliseMaterialPublication(await readJson(request));
        const resources = await store.update((database) => {
          const entries = body.changes.map((change) => {
            const resource = database.resources.find((item) => Number(item.id) === change.id);
            if (!resource) throw Object.assign(new Error("A material no longer exists. Refresh data and discard the draft before trying again."), { statusCode: 409 });
            if (Boolean(resource.published) !== change.previous) {
              throw Object.assign(new Error("A publication status changed elsewhere. Refresh data and discard the draft before trying again."), { statusCode: 409 });
            }
            return { resource, change };
          });
          for (const { resource, change } of entries) resource.published = change.published;
          addActivity(database, "material", "Material publication changes saved", `${entries.length} materials`);
          return entries.map(({ resource }) => resource);
        });
        json(response, 200, { resources });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/materials") {
        await writeMaterial(request, response, admin, null);
        return;
      }

      const materialMatch = pathname.match(/^\/api\/admin\/materials\/(\d+)$/);
      if (method === "PUT" && materialMatch) {
        await writeMaterial(request, response, admin, Number(materialMatch[1]));
        return;
      }

      const enquiryReplyMatch = pathname.match(/^\/api\/admin\/enquiries\/([a-zA-Z0-9_-]+)\/reply$/);
      if (method === "POST" && enquiryReplyMatch) {
        const body = await readJson(request);
        const currentAdmin = await requireUser(request, response, "admin");
        if (!currentAdmin) return;
        if (currentAdmin.id !== admin.id) {
          json(response, 401, { error: "Sign in again before sending a reply." });
          return;
        }
        const result = await enquiryReplies.send(enquiryReplyMatch[1], admin.id, body);
        json(response, result.httpStatus, { reply: result.reply, message: result.message });
        return;
      }
      const enquiryMatch = pathname.match(/^\/api\/admin\/enquiries\/([a-zA-Z0-9_-]+)$/);
      if (method === "PUT" && enquiryMatch) {
        const body = await readJson(request);
        const allowedStatuses = ["new", "contacted", "matched", "closed"];
        if (!allowedStatuses.includes(body.status)) {
          json(response, 400, { error: "Choose a valid enquiry status." });
          return;
        }
        const enquiry = await store.update((database) => {
          const current = database.enquiries.find((item) => item.id === enquiryMatch[1]);
          if (!current) return null;
          current.status = body.status;
          current.updatedAt = new Date().toISOString();
          addActivity(database, "enquiry", "Tuition enquiry updated", `${current.name} · ${body.status}`);
          return current;
        });
        if (!enquiry) {
          json(response, 404, { error: "Enquiry not found." });
          return;
        }
        json(response, 200, { enquiry });
        return;
      }

      const customerDeleteMatch = pathname.match(/^\/api\/admin\/customers\/([a-zA-Z0-9_-]+)$/);
      if (method === "DELETE" && customerDeleteMatch) {
        const id = customerDeleteMatch[1];
        const customer = (await store.read()).users.find((item) => item.id === id && item.role === "customer");
        if (!customer) {
          json(response, 404, { error: "Customer account not found." }); return;
        }
        await permanentlyDeleteCustomer(id);
        json(response, 200, { deleted: true, customerId: id });
        return;
      }

      const accessMatch = pathname.match(
        /^\/api\/admin\/customers\/([a-zA-Z0-9_-]+)\/subscription$/,
      );
      if (method === "PUT" && accessMatch) {
        const body = await readJson(request);
        const status = body.status;
        const planId = cleanId(body.planId);
        const billing = body.billing;
        let result;
        try {
          result = await store.update((database) => {
            const customer = database.users.find(
              (item) => item.id === accessMatch[1] && item.role === "customer",
            );
            if (!customer) return null;
            if (!accountIsActive(customer)) {
              throw Object.assign(new Error("Subscriptions cannot be assigned to a closed account."), { statusCode: 409 });
            }
            if (!database.plans.some((plan) => plan.id === planId)) {
              throw Object.assign(new Error("Choose a valid plan."), { statusCode: 400 });
            }
            database.subscriptions
              .filter((item) => item.userId === customer.id && item.status !== "cancelled")
              .forEach((item) => {
                item.status = "cancelled";
              });
            const subscription = {
              id: `sub_${crypto.randomUUID()}`,
              userId: customer.id,
              planId,
              billing,
              provider: "admin",
              status,
              currentPeriodEnd: nextBillingDate(billing),
              cancelAtPeriodEnd: false,
              createdAt: new Date().toISOString(),
            };
            database.subscriptions.push(subscription);
            addActivity(database, "subscription", "Customer access updated", `${customer.email} · ${planId} · ${status}`);
            return subscription;
          });
        } catch (error) {
          sendRequestError(response, error);
          return;
        }
        if (!result) {
          json(response, 404, { error: "Customer not found." });
          return;
        }
        json(response, 200, { subscription: publicSubscription(result) });
        return;
      }
    }

    json(response, 404, { error: "API route not found." });
  }

  async function handleRequest(request, response) {
    try {
      const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url);
        return;
      }

      const requestPath = decodeURIComponent(url.pathname);
      if (/(?:^|\/)\.env(?:[./]|$)/i.test(requestPath)) {
        json(response, 404, { error: "Not found." });
        return;
      }
      const relativePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
      const publicFile = publicFiles.has(relativePath) ? relativePath : "index.html";
      // Local Google origins and Stripe return URLs must share the same cookie host.
      if (googleAuth.settings.configured && publicFile === "index.html" &&
          ["GET", "HEAD"].includes(request.method) && !production) {
        const configuredOrigin = new URL(env.PUBLIC_BASE_URL || "http://127.0.0.1:4173");
        if (configuredOrigin.protocol === "http:" && configuredOrigin.hostname === "localhost" &&
            request.headers.host === `127.0.0.1:${configuredOrigin.port || "80"}`) {
          response.writeHead(307, { Location: `${configuredOrigin.origin}${url.pathname}${url.search}`, "Cache-Control": "no-store" });
          response.end();
          return;
        }
      }
      const maintenance = await currentMaintenance();
      if (maintenance.enabled && publicFile === "index.html" &&
          !["/admin", "/admin/", "/verify-email", "/verify-email/",
            "/forgot-password", "/forgot-password/", "/reset-password", "/reset-password/"].includes(requestPath) &&
          (await sessionUser(request))?.role !== "admin") {
        sendMaintenancePage(request, response, maintenance);
        return;
      }
      const resolved = path.join(root, publicFile);
      const content = fs.readFileSync(resolved);
      response.writeHead(200, {
        "Content-Type": types[path.extname(resolved)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Referrer-Policy": /^\/(?:forgot-password|reset-password)\/?$/.test(requestPath)
          ? "no-referrer" : "strict-origin-when-cross-origin",
        "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
        "Content-Security-Policy":
          `default-src 'self'; style-src 'self' 'unsafe-inline'${googleAuth.settings.configured ? " https://accounts.google.com/gsi/style" : ""}; script-src 'self'${googleAuth.settings.configured ? " https://accounts.google.com/gsi/client" : ""}; img-src 'self' data:; connect-src 'self'${googleAuth.settings.configured ? " https://accounts.google.com/gsi/" : ""}; frame-src 'self'${googleAuth.settings.configured ? " https://accounts.google.com/gsi/" : ""}; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https://checkout.stripe.com`,
      });
      response.end(content);
    } catch (error) {
      if (!error.statusCode || error.statusCode >= 500) {
        // SQL/provider exceptions can contain private records or credentials.
        console.error("A website request failed. Check storage availability and private server settings.");
      }
      if (!response.headersSent) {
        sendRequestError(response, error);
      } else {
        response.end();
      }
    }
  }
  const server = http.createServer((request, response) => {
    void storageGate.withShared(() => handleRequest(request, response)).catch(() => {
      if (!response.headersSent) json(response, 500, { error: "The request could not be completed." });
      else response.end();
    });
  });
  function sendMaintenancePage(request, response, settings, preview = false) {
    response.writeHead(preview ? 200 : 503, {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store",
      "Retry-After": "60", "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'",
    });
    response.end(request.method === "HEAD" ? undefined : maintenancePage(settings, { preview }));
  }
  let emailTimer;
  let accountTimer;
  server.storageGate = storageGate;
  server.runAccountMaintenance = () => storageGate.withShared(runAccountMaintenance);
  server.stopWorkers = () => {
    workersStopped = true;
    clearInterval(accountTimer);
    clearInterval(emailTimer);
  };
  server.dispose = async () => {
    server.stopWorkers();
    await storageGate.withExclusive(() => mailer.close?.());
  };
  server.on("listening", () => {
    if (workersStopped) return;
    if (options.accountWorker !== false) {
      const maintain = () => {
        void storageGate.withShared(runAccountMaintenance).catch(() => {
          console.error("Customer account maintenance could not finish; it will retry.");
        });
      };
      maintain();
      accountTimer = setInterval(maintain, 60000);
      accountTimer.unref();
    }
    if (options.emailWorker === false) return;
    void storageGate.withShared(() => outbox.flush()).catch(() => {});
    emailTimer = setInterval(() => { void storageGate.withShared(() => outbox.flush()).catch(() => {}); }, 60000);
    emailTimer.unref();
  });
  server.on("close", () => {
    void server.dispose().catch(() => {});
  });
  return server;
}

if (require.main === module) {
  require("./start");
}

module.exports = { createAppServer, createStore, createProductionDatabase, normaliseDatabase };
