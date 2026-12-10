(function exposeSiteValidation() {
  const application = typeof module !== "undefined" && module.exports
    ? require("./application-validation") : window.TutorApplicationValidation;
  const { validEmail, validPhone, YEARS } = application;
  const text = (label, max, required = true, type = "text") => ({ label, max, required, type });
  const choice = (label, choices, required = true) => ({ label, choices, required, type: "choice" });
  const flag = (label) => ({ label, type: "boolean", required: false });
  const name = text("a name", 100, true, "name");
  const email = text("an email address", 254, true, "email");
  const password = { ...text("a password", 128, true, "password"), min: 15 };
  const loginPassword = text("your password", 1024, true, "password");
  const privateDetails = {
    dateOfBirth: text("a date of birth", 10, false, "date"),
    mobileNumber: text("a phone number", 30, false, "phone"),
    address: text("an address", 500, false),
  };
  const tuitionTextFields = Object.freeze({
    heading: "Heading", name: "Tutor name", role: "Role or title", labels: "Detail labels",
    subjects: "Subjects", yearGroups: "Year groups", qualifications: "Qualifications",
    experience: "Experience", empty: "Message when no tutors are shown",
  });
  const tuitionListFields = Object.freeze(["subjects", "yearGroups", "qualifications", "experience"]);

  function defaultMaterialSubjects() {
    return [
      { id: "mathematics", name: "Mathematics", code: "0580", enabled: { KS3: true, KS4: true } },
      { id: "science", name: "Science", code: "", enabled: { KS3: true, KS4: false } },
      { id: "additional-mathematics", name: "Additional Mathematics", code: "0606", enabled: { KS3: false, KS4: true } },
      { id: "physics", name: "Physics", code: "0625", enabled: { KS3: false, KS4: true } },
      { id: "biology", name: "Biology", code: "0610", enabled: { KS3: false, KS4: true } },
      { id: "chemistry", name: "Chemistry", code: "0620", enabled: { KS3: false, KS4: true } },
    ].map((subject) => ({
      ...subject,
      enabledYears: Object.fromEntries(YEARS.map((year) => [year, subject.enabled[materialStageForYear(year)]])),
    }));
  }

  function materialStageForYear(year) {
    return YEARS.includes(year) ? (YEARS.indexOf(year) < 3 ? "KS3" : "KS4") : "";
  }

  function materialYears(stage = "") {
    return YEARS.filter((year) => !stage || materialStageForYear(year) === stage);
  }

  function normaliseMaterialSubjectGroup(input) {
    const fail = (message) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((key) => !["stage", "year", "subjects", "baseIds"].includes(key))) {
      fail("Send only the stage, year group, subjects and saved subject references.");
    }
    if (!["KS3", "KS4"].includes(input.stage) || !materialYears(input.stage).includes(input.year)) {
      fail("Choose a year group that belongs to the selected key stage.");
    }
    if (!Array.isArray(input.subjects) || input.subjects.length > 100) fail("Choose up to 100 subjects.");
    const subjects = input.subjects.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          Object.keys(item).some((key) => !["name", "code"].includes(key)) ||
          typeof item.name !== "string" || /[\x00-\x1f\x7f<>]/.test(item.name)) {
        fail("Enter a valid subject name without markup or control characters.");
      }
      const name = item.name.trim().replace(/ +/g, " ");
      if (!name || name.length > 80 || !/\p{L}/u.test(name)) fail("Enter a subject name of up to 80 characters using letters.");
      if (item.code !== undefined && typeof item.code !== "string") fail("Enter the syllabus code as text.");
      const code = (item.code || "").trim();
      if (code && !/^\d{4}$/.test(code)) fail("Use a four-digit syllabus code, or leave it blank.");
      return { name, code };
    });
    if (new Set(subjects.map((item) => item.name.toLowerCase())).size !== subjects.length) {
      fail("Add each subject only once.");
    }
    if (!Array.isArray(input.baseIds) || input.baseIds.length > 100 ||
        input.baseIds.some((id) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) ||
        new Set(input.baseIds).size !== input.baseIds.length) {
      fail("Refresh the saved subject references and try again.");
    }
    return { stage: input.stage, year: input.year, subjects, baseIds: [...input.baseIds] };
  }

  function normaliseMaterialPublication(input) {
    const fail = () => { throw Object.assign(new Error("Send up to 500 unique material IDs with boolean saved and new publication statuses."), { statusCode: 400 }); };
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((key) => key !== "changes") || !Array.isArray(input.changes) ||
        !input.changes.length || input.changes.length > 500) fail();
    const changes = input.changes.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          Object.keys(item).some((key) => !["id", "published", "previous"].includes(key)) ||
          !Number.isSafeInteger(item.id) || item.id < 1 ||
          typeof item.published !== "boolean" || typeof item.previous !== "boolean") fail();
      return { id: item.id, published: item.published, previous: item.previous };
    });
    if (new Set(changes.map((item) => item.id)).size !== changes.length) fail();
    return { changes };
  }

  function materialSubjectAvailable(subject, stage = "", year = "") {
    if (!subject || (stage && !["KS3", "KS4"].includes(stage))) return false;
    if (year) {
      const yearStage = materialStageForYear(year);
      if (!yearStage || (stage && yearStage !== stage)) return false;
      return typeof subject.enabledYears?.[year] === "boolean"
        ? subject.enabledYears[year] : subject.enabled?.[yearStage] === true;
    }
    return materialYears(stage).some((item) => materialSubjectAvailable(subject, stage, item));
  }

  function findMaterialSubject(settings, name) {
    const normalised = String(name || "").trim().toLowerCase();
    return settings.find((subject) => subject.name.toLowerCase() === normalised ||
      (subject.code && `${subject.name} (${subject.code})`.toLowerCase() === normalised));
  }

  function materialSubjectEnabled(settings, resource) {
    return materialSubjectAvailable(findMaterialSubject(settings, resource.subject), resource.stage, resource.year);
  }

  function materialSubjectLabel(subject, stage) {
    return subject.code && (stage === "KS4" || (!stage && !subject.enabled.KS3))
      ? `${subject.name} (${subject.code})` : subject.name;
  }

  function priceInSen(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) {
      throw Object.assign(new Error("Enter a price with up to two decimal places, zero or more."), { statusCode: 400 });
    }
    const [whole, decimals = ""] = String(value).split(".");
    const sen = BigInt(whole) * 100n + BigInt(decimals.padEnd(2, "0"));
    if (sen > BigInt(Number.MAX_SAFE_INTEGER)) throw Object.assign(new Error("The price is too large."), { statusCode: 400 });
    return Number(sen);
  }

  function discountBasisPoints(percent) {
    if (typeof percent !== "number" || !Number.isFinite(percent) || percent > 100 ||
        !/^\d+(?:\.\d{1,2})?$/.test(String(percent))) {
      throw Object.assign(new Error("Enter a discount from 0% to 100%, with up to two decimal places."), { statusCode: 400, field: "percent" });
    }
    return priceInSen(percent);
  }

  function annualPrice(monthly, percent) {
    if (!Number.isSafeInteger(monthly) || monthly < 0) {
      throw Object.assign(new Error("Enter a monthly price in whole ringgit, zero or more."), { statusCode: 400, field: "monthly" });
    }
    const monthlySen = priceInSen(monthly);
    const sen = (BigInt(monthlySen) * 12n * (10000n - BigInt(discountBasisPoints(percent))) + 5000n) / 10000n;
    if (sen > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw Object.assign(new Error("The annual price is too large."), { statusCode: 400, field: "monthly" });
    }
    const price = Number(sen) / 100;
    if (priceInSen(price) !== Number(sen)) throw Object.assign(new Error("The annual price is too large."), { statusCode: 400, field: "monthly" });
    return price;
  }

  function normaliseTuitionFormats(input) {
    const fail = () => { throw Object.assign(new Error("Choose valid About the Tutor formatting options."), { statusCode: 400, field: "formats" }); };
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((field) => !Object.hasOwn(tuitionTextFields, field))) fail();
    const formats = {};
    for (const [field, raw] of Object.entries(input)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
          Object.keys(raw).some((key) => !["weight", "size", "align", "italic", "underline", "list"].includes(key))) fail();
      const style = { weight: "default", size: "default", align: "left", italic: false, underline: false, list: "plain", ...raw };
      if (!["default", "normal", "bold"].includes(style.weight) ||
          !["default", "small", "large"].includes(style.size) ||
          !["left", "center", "right"].includes(style.align) ||
          typeof style.italic !== "boolean" || typeof style.underline !== "boolean" ||
          !["plain", "bullet"].includes(style.list) ||
          (style.list === "bullet" && !tuitionListFields.includes(field))) fail();
      formats[field] = style;
    }
    return formats;
  }
  const schemas = {
    login: { email, password: loginPassword },
    signup: { name, email, password },
    password: { currentPassword: loginPassword, newPassword: password, confirmPassword: password },
    googleLink: { currentPassword: loginPassword },
    tuitionFormatting: { formats: { label: "About the Tutor formatting", type: "tuitionFormats", required: true } },
    annualDiscount: { percent: { label: "an annual discount percentage", type: "percentage", required: true } },
    materialSubject: {
      stage: choice("a key stage", ["KS3", "KS4"]),
      year: choice("a year group", YEARS, false),
      enabled: { ...flag("subject availability"), required: true },
    },
    profile: { name, ...privateDetails },
    enquiry: {
      name, email, phone: text("a phone number", 30, false, "phone"),
      year: choice("a year group", YEARS), subject: text("a subject", 80),
      tutorId: text("a tutor", 100, false, "id"),
      time: text("your preferred days and times", 160), notes: text("your notes", 1500, false),
    },
    tutorLogin: { email, password },
    homepage: {
      headline: text("a homepage headline", 140), intro: text("a homepage introduction", 500),
      bookCoverText: text("book cover text", 40, false),
      subjectsHeading: text("a subject section heading", 100),
      subjectsIntro: text("a subject section introduction", 300),
    },
    tutor: {
      name, role: text("a role or title", 100), initials: text("initials", 6, false),
      subjects: { label: "subjects", type: "list", max: 20, itemMax: 80, required: false },
      email: { ...email, required: false }, qualifications: text("qualifications", 5000, false),
      experience: text("teaching experience", 5000, false),
      yearGroups: { label: "year groups", type: "list", max: 5, choices: YEARS, required: false },
      tuitionPublished: flag("tuition profile visibility"),
      ...privateDetails,
    },
    subject: {
      name: text("a subject name", 80), symbol: text("an icon or symbol", 12),
      description: text("a subject description", 240),
      status: choice("a subject status", ["available", "coming-soon"]),
      published: { ...flag("subject visibility"), required: true },
    },
    plan: {
      id: text("a plan ID", 80, true, "id"), name: text("a plan name", 80),
      years: text("the included years", 40),
      monthly: { label: "a monthly price", type: "price", required: true },
      annual: { label: "an annual price", type: "money", required: false },
      features: { label: "plan features", type: "list", max: 8, itemMax: 100, required: false },
      featured: flag("featured plan"), published: flag("plan visibility"),
    },
    material: {
      title: text("a material title", 140), stage: choice("a key stage", ["KS3", "KS4"]),
      year: choice("a year group", YEARS), subject: text("a subject", 80),
      type: text("a resource type", 50), topic: text("a topic", 100),
      description: text("a material description", 800), content: text("material text", 8000, false),
      code: text("a syllabus code", 20, false), session: text("an exam session", 50, false),
      paper: text("a paper label", 50, false), calculator: text("calculator guidance", 30, false),
      fileName: text("a PDF filename", 180, false),
      answers: flag("answers included"), published: flag("material visibility"),
    },
    checkout: {
      planId: text("a subscription plan", 80, true, "id"),
      billing: choice("a billing period", ["monthly", "annual"]),
    },
    access: {
      planId: text("a subscription plan", 80, true, "id"),
      billing: choice("a billing period", ["monthly", "annual"]),
      status: choice("an access status", ["active", "past_due", "cancelled"]),
    },
    enquiryStatus: { status: choice("an enquiry status", ["new", "contacted", "matched", "closed"]) },
  };

  function schemaForRequest(path, method = "GET") {
    const route = path.split("?")[0];
    if (!["POST", "PUT"].includes(method.toUpperCase())) return null;
    const exact = {
      "/api/auth/login": "login", "/api/auth/signup": "signup",
      "/api/auth/change-password": "password", "/api/account/profile": "profile",
      "/api/enquiries": "enquiry", "/api/admin/homepage": "homepage",
      "/api/admin/tuition-formatting": "tuitionFormatting",
      "/api/admin/annual-discount": "annualDiscount",
      "/api/staging/activate-subscription": "checkout",
      "/api/payments/create-checkout-session": "checkout",
    };
    if (exact[route]) return { schema: exact[route], partial: false };
    if (/^\/api\/admin\/tutors\/[a-zA-Z0-9_-]+\/login$/.test(route)) return { schema: "tutorLogin", partial: false };
    if (/^\/api\/admin\/customers\/[a-zA-Z0-9_-]+\/subscription$/.test(route)) return { schema: "access", partial: false };
    if (/^\/api\/admin\/enquiries\/[a-zA-Z0-9_-]+$/.test(route)) return { schema: "enquiryStatus", partial: false };
    if (/^\/api\/admin\/material-subjects\/[a-zA-Z0-9_-]+$/.test(route)) return { schema: "materialSubject", partial: false };
    for (const [pattern, schema] of [
      [/^\/api\/admin\/tutors(?:\/[a-zA-Z0-9_-]+)?$/, "tutor"],
      [/^\/api\/admin\/subjects(?:\/[a-zA-Z0-9_-]+)?$/, "subject"],
      [/^\/api\/admin\/plans(?:\/[a-zA-Z0-9_-]+)?$/, "plan"],
      [/^\/api\/(?:admin|staff)\/materials(?:\/\d+)?$/, "material"],
    ]) {
      if (pattern.test(route) && route !== "/api/admin/subjects/order") {
        return { schema, partial: method.toUpperCase() === "PUT" };
      }
    }
    return null;
  }

  function validate(schema, input, options = {}) {
    const errors = [];
    const values = {};
    const error = (field, message) => errors.push({ field, message });
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { values, errors: [{ field: "", message: "Enter the form details." }] };
    }
    const rules = schemas[schema];
    if (!rules) throw new Error("Unknown validation form.");
    const today = options.today || new Date().toISOString().slice(0, 10);
    for (const [field, rule] of Object.entries(rules)) {
      const raw = input[field];
      if (options.partial && raw === undefined) continue;
      if (rule.type === "tuitionFormats") {
        try { values[field] = normaliseTuitionFormats(raw); }
        catch (failure) { error(field, failure.message); }
        continue;
      }
      if (rule.type === "boolean" && raw !== undefined && typeof raw !== "boolean") {
        error(field, `Choose whether to enable ${rule.label}.`);
        continue;
      }
      if (rule.type === "list" && raw !== undefined && !Array.isArray(raw)) {
        error(field, `Enter ${rule.label} as a list.`);
        continue;
      }
      if (raw === undefined || raw === null || raw === "") {
        if (rule.required) error(field, `Enter ${rule.label}.`);
        else if (raw !== undefined) values[field] = rule.type === "list" ? [] : "";
        continue;
      }
      if (rule.type === "boolean") {
        if (typeof raw !== "boolean") error(field, `Choose whether to enable ${rule.label}.`);
        else values[field] = raw;
        continue;
      }
      if (rule.type === "price") {
        if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) {
          error(field, `Enter ${rule.label} in whole ringgit, zero or more.`);
        } else values[field] = raw;
        continue;
      }
      if (["money", "percentage"].includes(rule.type)) {
        try {
          if (rule.type === "percentage") discountBasisPoints(raw);
          else priceInSen(raw);
          values[field] = raw;
        } catch (failure) { error(field, failure.message); }
        continue;
      }
      if (rule.type === "list") {
        if (!Array.isArray(raw) || raw.length > rule.max ||
            raw.some((item) => typeof item !== "string" || !item.trim() ||
              /[\x00-\x1f\x7f]/.test(item) ||
              (rule.itemMax && item.trim().length > rule.itemMax) ||
              (rule.choices && !rule.choices.includes(item))) ||
            new Set(raw.map((item) => typeof item === "string" ? item.trim().toLowerCase() : item)).size !== raw.length) {
          error(field, `Enter up to ${rule.max} valid ${rule.label}, without duplicates${rule.itemMax ? `; each must be within ${rule.itemMax} characters` : ""}.`);
        } else values[field] = raw.map((item) => item.trim());
        continue;
      }
      if (typeof raw !== "string") {
        error(field, `Enter ${rule.label} as text.`);
        continue;
      }
      const value = rule.type === "password" ? raw : raw.trim();
      values[field] = value;
      if (!value && rule.required) error(field, `Enter ${rule.label}.`);
      else if (value.length > rule.max) error(field, `Keep ${rule.label} within ${rule.max} characters.`);
      else if (rule.type === "password" && (value.length < (rule.min || 1) || !value.trim())) {
        error(field, rule.min ? `Use a password between ${rule.min} and ${rule.max} characters.` : "Enter your password.");
      } else if (rule.type !== "password" && /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
        error(field, `Enter ${rule.label} without control characters.`);
      } else if (value) {
        if (rule.type === "name" && (!/\p{L}/u.test(value) || /[\r\n\t]/.test(value))) error(field, "Enter a name using letters, not just numbers or symbols.");
        if (rule.type === "email") {
          values[field] = value.toLowerCase();
          if (!validEmail(value)) error(field, "Enter a valid email address, such as name@example.com.");
        }
        if (rule.type === "phone" && !validPhone(value)) error(field, "Enter a phone number with 7–15 digits, such as +60 12 345 6789. Use + only at the start.");
        if (rule.type === "id" && !/^[a-zA-Z0-9_-]+$/.test(value)) error(field, "Use only letters, numbers, hyphens and underscores for the ID.");
        if (rule.type === "choice" && !rule.choices.includes(value)) error(field, `Choose a valid option for ${rule.label}.`);
        if (rule.type === "date") {
          const date = new Date(`${value}T00:00:00Z`);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) ||
              date.toISOString().slice(0, 10) !== value || value < "1900-01-01" || value > today) {
            error(field, "Enter a real date of birth from 1900 onwards that is not in the future.");
          }
        }
      }
    }
    if (schema === "password") {
      if (typeof input.confirmPassword === "string" && input.confirmPassword !== input.newPassword) error("confirmPassword", "The new passwords do not match.");
      if (input.newPassword && input.newPassword === input.currentPassword) error("newPassword", "Choose a new password different from your current password.");
    }
    if (schema === "homepage" && input.bookCoverText !== undefined &&
        (typeof input.bookCoverText !== "string" || !input.bookCoverText.trim() ||
          input.bookCoverText.replace(/\r\n?/g, "\n").split("\n").length > 2)) {
      error("bookCoverText", "Enter book cover text using up to two lines.");
    }
    if (["material", "materialSubject"].includes(schema) && ["KS3", "KS4"].includes(input.stage) && YEARS.includes(input.year)) {
      const expected = YEARS.indexOf(input.year) < 3 ? "KS3" : "KS4";
      if (input.stage !== expected) error("year", `Choose a ${input.stage === "KS3" ? "Year 7–9" : "Year 10–11"} year group for ${input.stage}.`);
    }
    if (schema === "enquiry" && typeof input.subject === "string" && input.subject.trim().toLowerCase() === "other" &&
        (typeof input.notes !== "string" || !input.notes.trim())) error("notes", "Tell us which subject you need in the notes.");
    return { values, errors };
  }

  function requireValid(schema, body, options) {
    const result = validate(schema, body, options);
    if (result.errors.length) {
      const first = result.errors[0];
      throw Object.assign(new Error(first.message), { statusCode: 400, field: first.field });
    }
    return result.values;
  }

  const formSchemas = {
    "admin-auth-form": "login", "tutor-login-form": "tutorLogin", "profile-form": "profile",
    "change-password-form": "password", "tutor-request-form": "enquiry",
    "google-link-form": "googleLink",
    "admin-annual-discount-form": "annualDiscount",
    "admin-homepage-form": "homepage", "admin-tutor-form": "tutor",
    "admin-subject-form": "subject", "admin-plan-form": "plan",
    "admin-material-form": "material", "admin-access-form": "access", "checkout-form": "checkout",
  };
  const validation = Object.freeze({
    schemas, formSchemas, schemaForRequest, validate, requireValid,
    tuitionTextFields, tuitionListFields, normaliseTuitionFormats,
    priceInSen, discountBasisPoints, annualPrice,
    defaultMaterialSubjects, findMaterialSubject, materialSubjectEnabled, materialSubjectLabel,
    materialStageForYear, materialYears, materialSubjectAvailable, normaliseMaterialSubjectGroup, normaliseMaterialPublication,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = validation;
  else window.SiteValidation = validation;
})();
