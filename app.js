let resources = [
  {
    id: 1,
    title: "Fractions and percentages practice",
    stage: "KS3",
    year: "Year 7",
    subject: "Mathematics",
    type: "Practice",
    topic: "Number",
    answers: true,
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
    code: "0625",
    session: "May/June 2027",
    paper: "Paper 4 · Set 2",
    calculator: "Calculator",
    description: "Extended theory paper with mark scheme and examiner notes.",
  },
];

let plans = [
  {
    id: "ks3",
    name: "KS3 Library",
    years: "Years 7–9",
    monthly: 100,
    annual: 1080,
    featured: false,
    features: ["All KS3 subjects", "Practice and revision", "Answers included", "New materials monthly"],
  },
  {
    id: "ks4",
    name: "KS4 IGCSE",
    years: "Years 10–11",
    monthly: 130,
    annual: 1404,
    featured: true,
    features: ["All KS4 subjects", "Exam preparation", "Mark schemes included", "Year 11 Trial Papers"],
  },
  {
    id: "complete",
    name: "Complete Library",
    years: "Years 7–11",
    monthly: 180,
    annual: 1944,
    featured: false,
    features: ["Every year group", "All subjects and resources", "Trial Papers", "Best for families"],
  },
];

let homepage = {};
let websitePages = {};
let subjects = [];
let materialSubjects = null;
let tuitionTutors = [];
let tuitionTextFormats = {};
const tuitionTextFields = {
  heading: "Heading", name: "Tutor name", role: "Role or title", labels: "Detail labels",
  subjects: "Subjects", yearGroups: "Year groups", qualifications: "Qualifications",
  experience: "Experience", empty: "Message when no tutors are shown",
};
const tuitionListFields = ["subjects", "yearGroups", "qualifications", "experience"];

const state = {
  user: null,
  maintenance: { enabled: false },
  maintenanceDirty: false,
  maintenanceDraft: null,
  adminMaintenanceTab: "page",
  emailTemplateDraft: null,
  emailTemplateDefaults: null,
  emailTemplateBusy: false,
  emailTemplateFeedback: "",
  emailTemplateError: "",
  emailTemplateTest: null,
  emailTemplateMode: "verification",
  verificationBusy: false,
  verificationMessage: "",
  verificationError: "",
  verificationComplete: false,
  passwordRecovery: {
    busy: false, email: "", message: "", error: "", token: "",
    invalidLink: false, complete: false, revision: 0,
  },
  accountLifecycleBusy: false,
  accountLifecycleError: "",
  accountLifecycleNotice: null,
  subscriptionsEnabled: false,
  google: { enabled: false, clientId: "" },
  subscription: null,
  checkout: null,
  chapters: { resourceIds: [], resources: [], orders: [], pending: null },
  chapterSelected: [],
  cartQuotes: {},
  cartReviewStatus: "idle",
  cartReviewError: "",
  chapterLoading: false,
  chapterPoll: { id: "", count: 0 },
  plansReady: false,
  plansLoading: false,
  plansError: "",
  invoices: null,
  invoicesLoading: false,
  invoicesError: "",
  invoice: null,
  invoiceId: "",
  invoiceLoading: false,
  invoiceError: "",
  staging: {
    ready: false,
    stripeConfigured: false,
    stripeMode: "test",
    allowStagingActivation: false,
  },
  billing: "monthly",
  filters: { query: "", stage: "", year: "", subject: "" },
  adminMaterialFilters: { query: "", stage: "", year: "", subject: "" },
  adminMaterialsTab: "learning",
  adminPricingTab: "subscription",
  materialSubjectDrafts: {},
  materialPublicationDraft: null,
  adminSection: "overview",
  adminWebsitePage: "homepage",
  websitePageDrafts: {},
  adminData: null,
  adminLoading: false,
  staffData: null,
  staffLoading: false,
  adminSubjectSaving: false,
  homepageDraft: null,
  tuitionFormattingDraft: null,
  tuitionFormattingField: "heading",
  tutorRequestDraft: null,
  commissionTab: "reports",
  commissionFilters: null,
  commissionReport: null,
  commissionReportQuery: "",
  commissionLoading: false,
  commissionError: "",
};
let countdownTimer;
let modalReturnFocus;
let pdfViewer;
let viewerGeneration = 0;
let pendingMaterialDisclaimer = null;
let plansRequestVersion = 0;
let commissionRequestVersion = 0;
let annualDiscountPercent = 10;
const materialPublicationSaving = new Set();

const main = document.querySelector("#main-content");
const header = document.querySelector("#site-header");
const footer = document.querySelector("#site-footer");
const modalRoot = document.querySelector("#modal-root");

async function api(path, options = {}) {
  if (options.body && window.SiteValidation) {
    const check = window.SiteValidation.schemaForRequest(path, options.method);
    if (check) window.SiteValidation.requireValid(check.schema, JSON.parse(options.body), { partial: check.partial });
  }
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (result.code === "MAINTENANCE") {
      state.maintenance = result.maintenance;
      if (getRoute().route !== "admin") location.reload?.();
    }
    const error = new Error(result.error || "The request could not be completed.");
    error.status = response.status;
    error.field = result.field;
    error.code = result.code;
    if (result.code === "EMAIL_VERIFICATION_REQUIRED" && state.user?.role === "customer") {
      state.user.emailVerificationRequired = true;
      state.user.emailVerified = false;
    }
    if (["ACCOUNT_INACTIVE", "ACCOUNT_DEACTIVATED", "ACCOUNT_BILLING_PENDING", "ACCOUNT_PENDING_DELETION"].includes(result.code)) {
      if (result.user) state.user = result.user;
      else if (result.code === "ACCOUNT_PENDING_DELETION") state.user = null;
      else if (state.user?.role === "customer") {
        state.user.accountStatus = result.accountStatus || "deactivated";
      }
      clearCustomerAccess();
      closeModal();
      state.accountLifecycleError = result.error || "Your account is not active.";
      if (result.code === "ACCOUNT_PENDING_DELETION") {
        state.accountLifecycleNotice = { status: "pending_deletion", deleteAfter: result.deleteAfter };
        go("account-deleted");
      } else go("reactivate-account");
    }
    throw error;
  }
  return result;
}

function formElementId(form) {
  // A control named "id" shadows HTMLFormElement.id in the plan editor.
  return form?.getAttribute?.("id") || (typeof form?.id === "string" ? form.id : "");
}

function formSchema(form) {
  const id = formElementId(form);
  if (id === "auth-form") return form.querySelector('[name="name"]') ? "signup" : "login";
  return window.SiteValidation?.formSchemas[id];
}

function prepareForms(root) {
  if (!window.SiteValidation) return;
  for (const form of root.querySelectorAll("form")) {
    const schema = formSchema(form);
    if (!schema) continue;
    for (const [name, rule] of Object.entries(window.SiteValidation.schemas[schema])) {
      for (const field of form.querySelectorAll(`[name="${name}"]`)) {
        if (rule.required && field.type !== "checkbox") field.required = true;
        if (rule.max && rule.type !== "list" && ["INPUT", "TEXTAREA"].includes(field.tagName) && field.type !== "number") field.maxLength = rule.max;
        if (rule.type === "list" && rule.itemMax && field.type !== "checkbox") field.maxLength = rule.max * rule.itemMax + rule.max - 1;
        if (rule.type === "password" && rule.min) field.minLength = rule.min;
        if (rule.type === "price") { field.min = "0"; field.max = String(Number.MAX_SAFE_INTEGER); field.step = "1"; }
        if (rule.type === "money") { field.min = "0"; field.step = "0.01"; }
        if (rule.type === "percentage") { field.min = "0"; field.max = "100"; field.step = "0.01"; }
        if (rule.type === "phone") { field.type = "tel"; field.inputMode = "tel"; }
        if (rule.type === "id") field.pattern = "[a-zA-Z0-9_-]+";
        if (rule.type === "date") { field.min = "1900-01-01"; field.max = new Date().toISOString().slice(0, 10); }
        const hint = rule.type === "password" && rule.min
          ? `Use ${rule.min}–${rule.max} characters.`
          : rule.type === "phone" ? "Use 7–15 digits, for example +60 12 345 6789." : "";
        if (hint && !field.parentElement.querySelector(".validation-hint")) {
          const help = document.createElement("small");
          help.className = "validation-hint";
          help.id = `${formElementId(form)}-${name}-hint`;
          help.textContent = hint;
          field.insertAdjacentElement("afterend", help);
          field.setAttribute("aria-describedby", `${field.getAttribute("aria-describedby") || ""} ${help.id}`.trim());
        }
      }
    }
    const features = form.querySelector('textarea[name="features"]');
    if (schema === "plan" && features) features.maxLength = 807;
  }
}

function validateForm(form) {
  const schema = formSchema(form);
  if (!schema || !window.SiteValidation) return;
  const data = new FormData(form);
  const payload = {};
  for (const [name, rule] of Object.entries(window.SiteValidation.schemas[schema])) {
    if (rule.type === "boolean") payload[name] = data.has(name);
    else if (rule.type === "list") {
      if (name === "yearGroups") payload[name] = data.getAll(name);
      else payload[name] = String(data.get(name) || "").split(name === "features" ? "\n" : ",").map((value) => value.trim()).filter(Boolean);
    } else if (["price", "money", "percentage"].includes(rule.type)) {
      const raw = data.get(name);
      payload[name] = raw === null || !raw.trim() ? "" : Number(raw);
    } else payload[name] = data.get(name);
  }
  if (schema === "plan" && form.dataset.plan) payload.id = form.dataset.plan;
  if (schema === "checkout") {
    payload.planId = form.dataset.plan;
    payload.billing = form.dataset.billing;
  }
  window.SiteValidation.requireValid(schema, payload);
  if (schema === "enquiry") {
    const matchingTutors = tutorsForSubject(payload.subject);
    if ((payload.tutorId && !matchingTutors.some((tutor) => tutor.id === payload.tutorId)) ||
        (matchingTutors.length && !payload.tutorId)) {
      throw Object.assign(new Error("Choose a tutor for this subject."), { field: "tutorId" });
    }
  }
  if (schema === "tutor") {
    if (payload.tuitionPublished && !payload.subjects.length) {
      throw Object.assign(new Error("Add at least one subject before showing this tuition profile."), { field: "subjects" });
    }
    const photo = data.get("profilePhoto");
    if ((photo?.name || photo?.size) &&
        (!photo.size || photo.size > 2 * 1024 * 1024 || !/\.(?:png|jpe?g)$/i.test(photo.name) ||
          (photo.type && !["image/png", "image/jpeg"].includes(photo.type)))) {
      throw Object.assign(new Error("Choose a JPG or PNG photo up to 2 MB."), { field: "profilePhoto" });
    }
  }
  if (schema === "material") {
    const file = data.get("file");
    const hasFile = Boolean(file?.name || file?.size);
    if (!hasFile && form.querySelector('[name="file"]').required) {
      throw Object.assign(new Error("Choose a PDF to upload."), { field: "file" });
    }
    if (hasFile && (!file.size || file.size > 8 * 1024 * 1024 || !/\.pdf$/i.test(file.name) ||
        (file.type && file.type !== "application/pdf"))) {
      throw Object.assign(new Error("Choose an unlocked PDF up to 8 MB and 100 pages."), { field: "file" });
    }
  }
}

function clearFormErrors(form) {
  for (const error of form.querySelectorAll(".validation-error")) error.remove();
  for (const message of form.querySelectorAll("#profile-success, #password-success, #profile-error, #password-error, #application-error")) message.hidden = true;
  for (const field of form.querySelectorAll("[aria-invalid]")) {
    field.removeAttribute("aria-invalid");
    const descriptions = (field.getAttribute("aria-describedby") || "").split(/\s+/)
      .filter((id) => id && !id.endsWith("-validation-error") && id !== "application-error");
    if (descriptions.length) field.setAttribute("aria-describedby", descriptions.join(" "));
    else field.removeAttribute("aria-describedby");
  }
}

function showFormError(form, error) {
  const rules = window.SiteValidation?.schemas[formSchema(form)] || {};
  const allowed = [...Object.keys(rules), "file"];
  const field = allowed.includes(error.field) ? form.querySelector(`[name="${error.field}"]`) : null;
  const message = document.createElement("p");
  message.className = "validation-error";
  message.id = `${formElementId(form)}-${field ? error.field : "form"}-validation-error`;
  message.setAttribute("role", "alert");
  message.textContent = error.message;
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", `${field.getAttribute("aria-describedby") || ""} ${message.id}`.trim());
    (field.closest(".field") || field.parentElement).append(message);
    field.focus();
    field.scrollIntoView({ block: "center", behavior: "smooth" });
  } else {
    form.prepend(message);
    message.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

async function loadCatalog() {
  const catalog = await api("/api/catalog");
  if (
    !Array.isArray(catalog.plans) ||
    !Array.isArray(catalog.resources) ||
    !Array.isArray(catalog.subjects) ||
    !catalog.homepage
  ) {
    throw new Error("Restart the website with the functional staging server.");
  }
  plans = catalog.plans;
  state.subscriptionsEnabled = catalog.subscriptionsEnabled === true;
  resources = catalog.resources;
  homepage = catalog.homepage;
  websitePages = catalog.websitePages || {};
  annualDiscountPercent = catalog.annualDiscountPercent ?? 10;
  subjects = catalog.subjects;
  materialSubjects = Array.isArray(catalog.materialSubjects) ? catalog.materialSubjects
    : window.SiteValidation?.defaultMaterialSubjects() || null;
  tuitionTutors = Array.isArray(catalog.tuitionTutors) ? catalog.tuitionTutors : [];
  try {
    tuitionTextFormats = window.SiteValidation?.normaliseTuitionFormats(catalog.tuitionTextFormats || {}) || {};
  } catch { tuitionTextFormats = {}; }
}

async function loadAdminData(force = false) {
  if (state.user?.role !== "admin" || state.adminLoading || (state.adminData && !force)) return;
  const ownerId = state.user.id;
  state.adminLoading = true;
  try {
    const data = await api("/api/admin/data");
    if (state.user?.id === ownerId && state.user?.role === "admin") {
      state.adminData = data;
      state.maintenance = data.maintenance || state.maintenance;
    }
  } catch (error) {
    if (state.user?.id !== ownerId || state.user?.role !== "admin") return;
    if (error.status === 401 || error.status === 403) {
      state.user = null;
      state.adminData = null;
      resetCommissionReport();
    } else {
      showToast(error.message);
    }
  } finally {
    state.adminLoading = false;
    if (getRoute().route === "admin") render();
  }
}

async function loadStaffData() {
  if (state.staffLoading) return;
  state.staffLoading = true;
  try {
    state.staffData = await api("/api/staff/materials");
  } catch (error) {
    showToast(error.message);
  } finally {
    state.staffLoading = false;
    if (getRoute().route === "tutor-dashboard") render();
  }
}

function filteredOwnerMaterials(data) {
  const filters = state.adminMaterialFilters;
  const query = filters.query.trim().toLowerCase();
  const selected = window.SiteValidation.findMaterialSubject(data.materialSubjects || [], filters.subject)?.name || filters.subject;
  return data.resources.filter((item) => {
    const subject = window.SiteValidation.findMaterialSubject(data.materialSubjects || [], item.subject);
    return (!filters.stage || item.stage === filters.stage) &&
      (!filters.year || item.year === filters.year) &&
      (!selected || (subject?.name || item.subject) === selected) &&
      (!query || `${item.title} ${item.topic || ""} ${item.subject} ${subject?.code || ""} ${item.type || ""}`.toLowerCase().includes(query));
  });
}

function materialList(data, { ownerFiltered = false } = {}) {
  const items = ownerFiltered ? filteredOwnerMaterials(data) : data.resources;
  const draft = state.user?.role === "admin" ? ownerPublicationDraft() : null;
  const pending = draft ? Object.values(draft.changes) : [];
  const publicationNote = draft ? `<div class="material-subject-actions">
      <button class="button small" type="button" data-action="save-material-publication" ${!pending.length || draft.saving ? "disabled" : ""}>${draft.saving ? "Saving…" : "Save changes"}</button>
      <button class="button secondary small" type="button" data-action="discard-material-publication" ${!pending.length || draft.saving ? "disabled" : ""}>Discard changes</button>
    </div><p class="admin-content-note" role="status">${escapeHtml(draft.error || (pending.length
      ? `${pending.length} unsaved publication changes, including any hidden by filters. Customers see the saved status until you save.`
      : "Publication toggles are saved only when you select Save changes."))}</p>` : "";
  return `<div class="dashboard-card">
    <div class="section-heading"><div><h2>Learning materials</h2><p>Upload an unlocked PDF, up to 8 MB and 100 pages. Published PDFs open in the customer viewer.</p></div><button class="button small" data-action="add-material">Add material</button></div>
    ${publicationNote}
    ${ownerFiltered ? `<p class="admin-content-note" role="status">${items.length} of ${data.resources.length} materials match your filters. Unpublished materials and hidden subjects remain available here.</p>` : ""}
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Title</th><th>Year</th><th>PDF</th><th>Status</th><th></th></tr></thead><tbody>
      ${items.map((item) => {
        const change = draft?.changes[item.id];
        const published = change ? change.published : Boolean(item.published);
        const saving = draft?.saving || materialPublicationSaving.has(Number(item.id));
        return `<tr><td><strong>${escapeHtml(item.title)}</strong><br /><small>${escapeHtml(item.subject)}</small></td><td>${escapeHtml(item.year)}<br /><small>${escapeHtml(item.stage)}</small></td><td>${item.storedFile ? `${escapeHtml(item.fileName || "Uploaded PDF")}${item.pageCount ? `<br /><small>${item.pageCount} pages</small>` : ""}` : "PDF not uploaded"}</td><td><button class="material-publish-toggle" type="button" role="switch" aria-checked="${published}" aria-label="Publish ${escapeHtml(item.title)}" title="${published ? "Unpublish" : "Publish"} this material" data-action="toggle-material-publication" data-resource="${item.id}" ${saving ? "disabled" : ""}><span class="material-publish-track" aria-hidden="true"><span class="material-publish-thumb"></span></span><span>${saving ? "Saving…" : published ? "Published" : "Unpublished"}</span></button>${change ? '<small class="admin-content-note">Not saved</small>' : ""}</td><td><div class="material-row-actions"><button class="button secondary small" data-action="edit-material" data-resource="${item.id}">Edit</button>${item.storedFile ? `<button class="button secondary small" data-action="remove-material-pdf" data-resource="${item.id}">Remove PDF</button>` : ""}</div></td></tr>`;
      }).join("")}
    </tbody></table></div>
    ${items.length ? "" : data.resources.length && ownerFiltered
      ? '<div class="empty-state"><h3>No materials match these filters</h3><button class="button secondary small" type="button" data-action="clear-admin-material-filters">Clear filters</button></div>'
      : '<p class="admin-content-note">Add your first PDF material to get started.</p>'}
  </div>`;
}

function renderTutorDashboard() {
  if (!state.user || state.user.role !== "tutor") {
    return `<div class="page-shell"><section class="section"><div class="empty-state"><h1>Tutor sign-in required</h1><a class="button" href="#/signin">Sign in</a></div></section></div>`;
  }
  if (!state.staffData) {
    if (!state.staffLoading) setTimeout(loadStaffData, 0);
    return `<div class="page-shell"><section class="section"><p>Loading your materials…</p></section></div>`;
  }
  return `<div class="page-shell"><header class="page-header"><h1>Tutor dashboard</h1><p>Upload and publish your own learning materials.</p><a class="button secondary small" href="#/profile">Profile</a></header><section class="section">${materialList(state.staffData)}</section></div>`;
}

async function refreshStagingState() {
  const status = await api("/api/status");
  if (status.mode !== "staging") {
    throw new Error("Restart the website with the functional staging server.");
  }
  if (state.user?.id !== status.user?.id) {
    resetInvoices();
    resetPlanStatus();
    state.tutorRequestDraft = null;
  }
  state.user = status.user;
  if (!status.user && status.accountStatus === "pending_deletion") {
    state.accountLifecycleNotice = { status: "pending_deletion", deleteAfter: status.deleteAfter };
    go("account-deleted");
  }
  if (inactiveCustomer()) clearCustomerAccess();
  state.maintenance = status.maintenance || { enabled: false };
  if (!state.maintenance.enabled || state.user?.role === "admin") await loadCatalog();
  state.subscriptionsEnabled = status.subscriptionsEnabled === true;
  state.google = status.google || { enabled: false, clientId: "" };
  state.subscription = inactiveCustomer() ? null : status.subscription;
  state.checkout = inactiveCustomer() ? null : status.checkout || null;
  state.chapters = inactiveCustomer() ? { resourceIds: [], resources: [], orders: [], pending: null }
    : status.chapters || { resourceIds: [], resources: [], orders: [], pending: null };
  restoreMaterialCart();
  pruneIncludedCart();
  state.staging = {
    ready: true,
    stripeConfigured: status.stripeConfigured,
    stripeMode: status.stripeMode || "test",
    allowStagingActivation: status.allowStagingActivation,
  };
}

function resetPlanStatus() {
  plansRequestVersion++;
  state.plansReady = false;
  state.plansLoading = false;
  state.plansError = "";
  state.checkout = null;
}

async function refreshPlanStatus() {
  if (state.user?.role !== "customer" || inactiveCustomer() || state.plansLoading) return;
  const userId = state.user.id;
  const version = ++plansRequestVersion;
  state.plansLoading = true;
  state.plansError = "";
  try {
    const result = await api("/api/account/subscription");
    if (version !== plansRequestVersion || state.user?.id !== userId) return;
    state.subscription = result.subscription;
    state.subscriptionsEnabled = result.subscriptionsEnabled === true;
    state.checkout = result.checkout || null;
    if (result.chapters) state.chapters = result.chapters;
    if (!state.plansReady && subscriptionBlocksCheckout()) state.billing = state.subscription.billing;
    state.plansReady = true;
    pruneIncludedCart();
  } catch (error) {
    if (version !== plansRequestVersion || state.user?.id !== userId) return;
    state.plansReady = false;
    state.plansError = "We could not check your purchases and access. Refresh before starting a payment.";
  } finally {
    if (version === plansRequestVersion && state.user?.id === userId) {
      state.plansLoading = false;
      if (["pricing", "checkout", "chapters", "materials", "library", "cart"].includes(getRoute().route)) render({ preserveScroll: true });
    }
  }
}

function subscriptionBlocksCheckout() {
  const subscription = state.subscription;
  return subscriptionIsCurrent() || Boolean(subscription?.provider === "stripe" &&
    !["cancelled", "canceled", "incomplete_expired"].includes(subscription.status));
}

function renderPlanStatus() {
  if (state.user?.role !== "customer") return "";
  if (!state.plansReady && !state.plansLoading && !state.plansError) setTimeout(refreshPlanStatus, 0);
  if (state.plansError) return `<div class="plan-status-panel" role="alert"><p>${escapeHtml(state.plansError)}</p><button class="button secondary small" data-action="refresh-plans">Check access again</button></div>`;
  if (!state.plansReady) return `<p class="plan-status-loading" role="status">Checking your access…</p>`;
  if (subscriptionBlocksCheckout()) {
    const subscription = state.subscription;
    const plan = plans.find((item) => item.id === subscription.planId);
    const paid = subscriptionIsCurrent();
    const needsPayment = ["past_due", "unpaid", "incomplete", "pending"].includes(subscription.status);
    const title = needsPayment ? "Your payment needs attention" : subscription.status === "paused" ? "Your subscription is paused" : "Your current plan";
    const dateLabel = subscription.cancelAtPeriodEnd ? "Access until" : needsPayment || !paid ? "Paid access until" : "Next renewal";
    return `<section class="plan-status-panel" aria-label="Your subscription">
      <div><span class="plan-current-label">${title}</span><h2>${escapeHtml(plan?.name || "Library plan")}</h2>
        <p>${subscription.billing === "annual" ? "Yearly billing" : "Monthly billing"}${subscription.currentPeriodEnd ? ` · ${dateLabel}: ${formatDate(subscription.currentPeriodEnd)}` : ""}</p>
        <p class="plan-status-note">${subscription.cancelAtPeriodEnd ? "Renewal is cancelled. You can keep using your materials until the paid period ends." : needsPayment ? "Check your payment details. Starting another subscription could charge you twice." : "You already have a subscription. Use billing management for payment details and cancellation."}</p></div>
      <div class="plan-status-actions">${paid ? '<a class="button small" href="#/library">Open My Library</a>' : ""}
        ${state.user.stripeCustomerId ? '<button class="button secondary small" data-action="payment-details">Manage subscription</button>' : '<a class="button secondary small" href="#/contact">Contact the owner</a>'}</div>
    </section>`;
  }
  if (state.checkout) {
    const plan = plans.find((item) => item.id === state.checkout.planId);
    const complete = state.checkout.status === "complete";
    return `<section class="plan-status-panel" aria-label="Pending checkout"><div>
      <span class="plan-current-label">${complete ? "Waiting for payment confirmation" : "You have a checkout in progress"}</span>
      <h2>${escapeHtml(plan?.name || "Library plan")}</h2><p>${state.checkout.billing === "annual" ? "Yearly billing" : "Monthly billing"}</p>
      <p class="plan-status-note">${complete ? "Please do not pay again. Your library opens after payment is confirmed." : !state.subscriptionsEnabled
        ? "New subscriptions are paused. You can cancel this earlier checkout or contact the owner to check its payment status."
        : state.checkout.priceChanged
        ? `Prices have changed. Your earlier checkout keeps its quoted price of RM${Number(state.checkout.quotedPrice).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Cancel it and choose the plan again to use today's price.`
        : "Continue your existing checkout, or cancel it before choosing another plan."}</p></div>
      <div class="plan-status-actions">${complete ? '<button class="button secondary small" data-action="refresh-plans">Check payment status</button>' : `${state.subscriptionsEnabled ? '<button class="button small" data-action="resume-checkout">Continue checkout</button>' : ""}<button class="button secondary small" data-action="cancel-checkout">Cancel checkout</button>`}</div></section>`;
  }
  if (state.subscription?.currentPeriodEnd) return `<p class="plan-status-loading">Your previous paid period ended on ${formatDate(state.subscription.currentPeriodEnd)}. ${state.subscriptionsEnabled ? "You can choose a new plan." : "You can buy individual materials."}</p>`;
  return "";
}

function formatDate(value) {
  if (!value) return "Not available";
  return new Date(value).toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function resetInvoices() {
  resetCommissionReport();
  state.invoices = null;
  state.invoicesLoading = false;
  state.invoicesError = "";
  state.invoice = null;
  state.invoiceId = "";
  state.invoiceLoading = false;
  state.invoiceError = "";
  state.chapters = { resourceIds: [], resources: [], orders: [], pending: null };
  state.chapterPoll = { id: "", count: 0 };
}

async function loadInvoices(force = false) {
  if (state.user?.role !== "customer" || inactiveCustomer() || state.invoicesLoading || (state.invoices && !force)) return;
  const userId = state.user.id;
  state.invoicesLoading = true;
  state.invoicesError = "";
  try {
    const saved = await api("/api/account/invoices");
    if (state.user?.id !== userId) return;
    state.invoices = saved.invoices;
    if (getRoute().route === "library") render({ preserveScroll: true });
    if (state.user.stripeCustomerId && state.staging.stripeConfigured) {
      const synced = await api("/api/account/invoices/sync", { method: "POST", body: "{}" });
      if (state.user?.id !== userId) return;
      state.invoices = synced.invoices;
    }
  } catch (error) {
    if (state.user?.id === userId) state.invoicesError = state.invoices
      ? "Recent payments could not be checked. Your saved invoices are still available. Try Refresh invoices."
      : error.message;
  } finally {
    if (state.user?.id === userId) {
      state.invoicesLoading = false;
      if (getRoute().route === "library") render({ preserveScroll: true });
    }
  }
}

function invoiceMoney(amount, currency) {
  return new Intl.NumberFormat("en-MY", { style: "currency", currency: currency.toUpperCase() }).format(amount / 100);
}

function renderInvoiceHistory() {
  if (state.invoices === null && !state.invoicesLoading && !state.invoicesError) setTimeout(loadInvoices, 0);
  const invoices = state.invoices || [];
  return `<section class="invoice-history dashboard-card" id="invoice-history" aria-labelledby="invoice-history-title">
    <div class="section-heading"><div><h2 id="invoice-history-title">Invoices</h2><p>Invoices for subscription payments and chapter purchases stay in your account.</p></div>
      <button class="button secondary small" type="button" data-action="refresh-invoices" ${state.invoicesLoading ? "disabled" : ""}>${state.invoicesLoading ? "Checking payments…" : "Refresh invoices"}</button></div>
    ${state.invoicesError ? `<p class="invoice-feedback" role="alert">${escapeHtml(state.invoicesError)}</p>` : ""}
    ${invoices.length ? `<div class="invoice-list">${invoices.map((invoice) => `<article class="invoice-row">
      <div class="invoice-reference"><span class="status active">Paid${invoice.testMode ? " · Test" : ""}</span><h3>${escapeHtml(invoice.number)}</h3><p>${escapeHtml(invoice.planName)}<br />${formatDate(invoice.paidAt || invoice.issuedAt)}</p></div>
      <span class="invoice-amount">${invoiceMoney(invoice.amountPaid, invoice.currency)}</span>
      <a class="button secondary small" href="#/invoice?id=${encodeURIComponent(invoice.id)}" aria-label="View invoice ${escapeHtml(invoice.number)}">View invoice</a>
    </article>`).join("")}</div>` : `<p class="invoice-empty" role="status">${state.invoicesLoading ? "Loading your invoices…" : state.invoicesError ? "Try refreshing your invoice history." : "No paid invoices yet. Your first invoice appears here after Stripe confirms a successful payment."}</p>`}
  </section>`;
}

async function loadInvoice(id) {
  if (state.user?.role !== "customer") return;
  const userId = state.user.id;
  state.invoiceId = id;
  state.invoice = null;
  state.invoiceError = "";
  state.invoiceLoading = true;
  try {
    const result = await api(`/api/account/invoices/${encodeURIComponent(id)}`);
    if (state.user?.id === userId && state.invoiceId === id) state.invoice = result.invoice;
  } catch (error) {
    if (state.user?.id === userId && state.invoiceId === id) state.invoiceError = error.message;
  } finally {
    if (state.user?.id === userId && state.invoiceId === id) {
      state.invoiceLoading = false;
      if (getRoute().route === "invoice") render();
    }
  }
}

function renderInvoice(params) {
  if (inactiveCustomer()) return renderAccountLifecycle();
  if (state.user?.role !== "customer") {
    return `<div class="page-shell"><section class="section"><h1>Sign in to view your invoice</h1><a class="button" href="#/signin">Sign in</a></section></div>`;
  }
  const id = params.get("id") || "";
  if (!/^in_[a-zA-Z0-9_]{1,250}$/.test(id)) {
    return `<div class="page-shell"><section class="section"><h1>Invoice not found</h1><a class="button" href="#/library">Back to My Library</a></section></div>`;
  }
  if (state.invoiceId !== id) setTimeout(() => loadInvoice(id), 0);
  const invoice = state.invoiceId === id ? state.invoice : null;
  if (!invoice) return `<div class="page-shell"><section class="section"><a href="#/library">Back to My Library</a><p role="status">${escapeHtml(state.invoiceId === id && state.invoiceError ? state.invoiceError : "Loading your invoice…")}</p></section></div>`;
  const address = invoice.customerAddress
    ? [invoice.customerAddress.line1, invoice.customerAddress.line2,
      [invoice.customerAddress.postal_code, invoice.customerAddress.city].filter(Boolean).join(" "),
      invoice.customerAddress.state, invoice.customerAddress.country].filter(Boolean).join("\n")
    : invoice.profileBillingAddress;
  const amount = (value) => invoiceMoney(value, invoice.currency);
  return `<div class="page-shell invoice-page">
    <div class="invoice-toolbar"><a class="profile-back-link" href="#/library">Back to My Library</a><button class="button small" type="button" data-action="print-invoice">Print invoice</button></div>
    <article class="invoice-sheet" aria-labelledby="invoice-title">
      <header class="invoice-heading"><div><img src="/assets/igcse-logo.png" alt="IGCSE Library" class="invoice-logo" /><p>${escapeHtml(invoice.sellerName)}</p></div>
        <div><h1 id="invoice-title">Invoice</h1><p>${escapeHtml(invoice.number)}</p><span class="invoice-paid">Paid${invoice.testMode ? " · Sandbox test" : ""}</span></div></header>
      ${invoice.testMode ? '<p class="invoice-test-note">Test invoice — no real money was charged.</p>' : ""}
      <div class="invoice-details"><section><h2>Billed to</h2><p>${escapeHtml(invoice.customerName)}<br />${escapeHtml(invoice.customerEmail)}</p>${address ? `<p class="invoice-address">${escapeHtml(address)}</p>` : ""}</section>
        <dl><div><dt>Invoice date</dt><dd>${formatDate(invoice.issuedAt)}</dd></div><div><dt>Paid on</dt><dd>${formatDate(invoice.paidAt)}</dd></div><div><dt>Billing</dt><dd>${invoice.billing === "one_time" ? "One-time chapter purchase" : invoice.billing === "annual" ? "Annual subscription" : invoice.billing === "monthly" ? "Monthly subscription" : "Subscription"}</dd></div></dl></div>
      <div class="table-wrap"><table class="invoice-items"><thead><tr><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Amount</th></tr></thead><tbody>
        ${invoice.lines.length ? invoice.lines.map((line) => `<tr><td>${escapeHtml(line.description)}${line.periodStart && line.periodEnd ? `<small>${formatDate(line.periodStart)} – ${formatDate(line.periodEnd)}</small>` : ""}</td><td>${line.quantity}</td><td>${amount(line.amount)}</td></tr>`).join("") : `<tr><td>${escapeHtml(invoice.planName)}</td><td>1</td><td>${amount(invoice.subtotal)}</td></tr>`}
      </tbody></table></div>
      <dl class="invoice-totals"><div><dt>Subtotal</dt><dd>${amount(invoice.subtotal)}</dd></div>${invoice.discount ? `<div><dt>Discount</dt><dd>−${amount(invoice.discount)}</dd></div>` : ""}${invoice.tax ? `<div><dt>Tax</dt><dd>${amount(invoice.tax)}</dd></div>` : ""}<div><dt>Total</dt><dd>${amount(invoice.total)}</dd></div><div class="invoice-total-paid"><dt>Amount paid</dt><dd>${amount(invoice.amountPaid)}</dd></div></dl>
      <footer class="invoice-sheet-footer"><p>Payment confirmed by Stripe. Keep this invoice for your records.</p><p>This saved payment invoice is not a MyInvois-validated e-invoice.</p></footer>
    </article></div>`;
}

function icon(name) {
  const icons = {
    menu: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    chevron: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 7 5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/><path d="m16.2 16.2 4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    cart: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 4h2l2.2 11.1a2 2 0 0 0 2 1.6H18a2 2 0 0 0 2-1.6L21 8H6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9" cy="20" r="1.2" fill="currentColor"/><circle cx="18" cy="20" r="1.2" fill="currentColor"/></svg>',
    book: '<svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 7.5c4.7-.8 8.7.2 12 3.1v16.1c-3.3-2.9-7.3-3.9-12-3.1V7.5Z" stroke="currentColor" stroke-width="2"/><path d="M28 7.5c-4.7-.8-8.7.2-12 3.1v16.1c3.3-2.9 7.3-3.9 12-3.1V7.5Z" stroke="currentColor" stroke-width="2"/><path d="M7 11.5c2.5-.1 4.5.5 6 1.8M25 11.5c-2.5-.1-4.5.5-6 1.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  };
  return icons[name] || "";
}

function getRoute() {
  const raw = location.hash.replace(/^#\/?/, "") || "home";
  const [route, search = ""] = raw.split("?");
  return { route, params: new URLSearchParams(search) };
}

function go(route) {
  location.hash = `#/${route}`;
}

function renderHeader() {
  const current = getRoute().route;
  header.innerHTML = `
    <div class="header-inner">
      <a class="brand" href="#/home" aria-label="IGCSE Library home">
        <img class="site-logo" src="/assets/igcse-logo.png" alt="IGCSE Library" width="575" height="423" fetchpriority="high" />
      </a>
      <button class="menu-toggle" type="button" data-action="toggle-menu" aria-label="Open menu" aria-expanded="false">
        ${icon("menu")}
      </button>
      <nav class="main-nav" aria-label="Main navigation">
        <a class="nav-link ${current === "home" ? "active" : ""}" href="#/home">Home</a>
        <div class="nav-item">
          <button class="nav-trigger" type="button" data-action="dropdown" aria-expanded="false">
            IGCSE Materials ${icon("chevron")}
          </button>
          <div class="dropdown" hidden>
            <a href="#/materials?stage=KS3">KS3 · Years 7–9</a>
            <a href="#/materials?stage=KS4">KS4 · Years 10–11</a>
            <a href="#/trials">Year 11 Trial Papers</a>
          </div>
        </div>
        <div class="nav-item">
          <button class="nav-trigger" type="button" data-action="dropdown" aria-expanded="false">
            Online Tuition ${icon("chevron")}
          </button>
          <div class="dropdown" hidden>
            <a href="#/tuition?subject=Mathematics">Mathematics</a>
            <a href="#/tuition?subject=Additional%20Mathematics">Additional Mathematics</a>
            <a href="#/tuition?subject=Physics">Physics</a>
            <a href="#/tuition?subject=Science">Science</a>
            <a href="#/request">Request a Tutor</a>
            <a href="#/be-a-tutor">Be a tutor</a>
          </div>
        </div>
        <a class="nav-link ${current === "pricing" || current === "chapters" ? "active" : ""}" href="#/pricing">${state.subscriptionsEnabled ? "Plans" : "Buy materials"}</a>
        <a class="nav-link" href="#/materials" aria-label="Search materials">${icon("search")} Search</a>
      </nav>
      <div class="header-actions">
        ${!state.user || state.user.role === "customer" ? `<a class="header-cart${current === "cart" ? " active" : ""}" href="#/cart" aria-label="Cart, ${state.chapterSelected.length} ${state.chapterSelected.length === 1 ? "material" : "materials"}"${current === "cart" ? ' aria-current="page"' : ""}>${icon("cart")}<span class="cart-count" aria-hidden="true">${state.chapterSelected.length}</span></a>` : ""}
        ${
          state.user
            ? `${state.user.role === "admin" ? '<a class="button secondary small dashboard-shortcut" href="#/admin">Admin Dashboard</a>' : state.user.role === "tutor" ? '<a class="button secondary small dashboard-shortcut" href="#/tutor-dashboard">Tutor dashboard</a>' : '<a class="button secondary small dashboard-shortcut" href="#/library">My Library</a>'}
               <button class="button small" type="button" data-action="account-menu">${escapeHtml(state.user.name.split(" ")[0])}</button>`
            : `<a class="button secondary small signin-link" href="#/signin">Sign in</a>
               <a class="button small signup-link" href="#/signin?mode=signup">Sign up</a>`
        }
      </div>
    </div>
  `;
}

function renderFooter() {
  footer.innerHTML = `
    <div class="footer-inner">
      <div>
        <a class="brand" href="#/home" aria-label="IGCSE Library home">
          <img class="footer-logo" src="/assets/igcse-logo.png" alt="IGCSE Library" width="575" height="423" />
        </a>
        <p style="margin-top:18px">Learning materials and thoughtful tuition for Years 7–11.</p>
      </div>
      <div class="footer-links">
        <strong>Learn</strong>
        <a href="#/materials">Browse materials</a>
        <a href="#/trials">Trial Papers</a>
        <a href="#/pricing">${state.subscriptionsEnabled ? "Subscription plans" : "Buy materials"}</a>
      </div>
      <div class="footer-links">
        <strong>Tuition</strong>
        <a href="#/tuition?subject=Mathematics">Subjects</a>
        <a href="#/request">Request a tutor</a>
        <a href="#/be-a-tutor">Be a tutor</a>
      </div>
      <div class="footer-links">
        <strong>Information</strong>
        <a href="#/about">About</a>
        <a href="#/contact">Contact and FAQs</a>
        <a href="#/policies">Policies and terms</a>
      </div>
    </div>
    <div class="footer-bottom">© 2026 IGCSE Library. Functional staging environment.</div>
  `;
}

function renderHome() {
  return `
    <div class="page-shell home-page">
      <section class="hero">
        <div class="hero-copy">
          <div class="hero-kicker"><span>IGCSE ready</span> Resources for Years 7–11</div>
          <h1>${escapeHtml(homepage.headline)}</h1>
          <p>${escapeHtml(homepage.intro)}</p>
          <div class="hero-actions">
            <a class="button" href="#/materials">Browse materials</a>
            <a class="button secondary" href="#/trials">Year 11 Trial Papers</a>
          </div>
          <div class="trust-line">
            <a href="#/request">Request a tutor</a>
          </div>
        </div>
        <div class="library-orbit" aria-label="Digital book: ${escapeHtml(homepage.bookCoverText || "IGCSE\nLIBRARY")}. Surrounded by learning resources">
          <div class="orbit-line orbit-one" aria-hidden="true"></div>
          <div class="orbit-line orbit-two" aria-hidden="true"></div>
          <div class="orbit-dot dot-one" aria-hidden="true"></div>
          <div class="orbit-dot dot-two" aria-hidden="true"></div>
          <div class="orbit-dot dot-three" aria-hidden="true"></div>
          <div class="floating-sheet sheet-revision" aria-hidden="true">
            <strong>Revision notes</strong><i></i><i></i><i></i>
          </div>
          <div class="floating-sheet sheet-practice" aria-hidden="true">
            <strong>Worksheets</strong><span>✓</span><span>✓</span><span>✓</span>
          </div>
          <div class="floating-sheet sheet-trial" aria-hidden="true">
            <strong>Trial papers</strong><div class="paper-chart"></div>
          </div>
          <div class="digital-book" aria-hidden="true">
            <div class="digital-book-cover">
              ${icon("book")}
              <strong class="${(homepage.bookCoverText || "IGCSE\nLIBRARY").length > 24 ? "long-book-title" : ""}">${escapeHtml(homepage.bookCoverText || "IGCSE\nLIBRARY")}</strong>
            </div>
          </div>
        </div>
      </section>

      ${subjects.length ? `<section class="section">
        <div class="section-heading">
          <div>
            <h2>${escapeHtml(homepage.subjectsHeading)}</h2>
            <p>${escapeHtml(homepage.subjectsIntro)}</p>
          </div>
          <a class="button ghost" href="#/materials">See all materials</a>
        </div>
        <div class="subject-grid">
          ${subjects.map(subjectCard).join("")}
        </div>
      </section>` : ""}

      <div class="stage-band">
        <section class="section">
          <div>
            <h2>Built around each school year</h2>
            <p>KS3 resources strengthen foundations. KS4 materials move students deliberately towards IGCSE exam readiness.</p>
          </div>
          <div class="stage-list">
            <a class="stage-link" href="#/materials?stage=KS3">
              <span><strong>KS3 foundations</strong><br />Years 7, 8 and 9</span>
              <span>Browse KS3</span>
            </a>
            <a class="stage-link" href="#/materials?stage=KS4">
              <span><strong>KS4 IGCSE preparation</strong><br />Years 10 and 11</span>
              <span>Browse KS4</span>
            </a>
          </div>
        </section>
      </div>

      ${state.subscriptionsEnabled ? `<div class="promo-strip">
        <div class="promo-inner">
          <span class="promo-icon" aria-hidden="true">${icon("cart")}</span>
          <strong>${annualDiscountPercent > 0 ? `Subscribe annually and save ${annualDiscountPercent}%` : "Subscribe annually"}</strong>
          <a class="button small" href="#/pricing">View plans</a>
        </div>
      </div>` : ""}

      <section class="section">
        <div class="feature-panel">
          <div>
            <span class="feature-badge">Year 11 essential</span>
            <h2>Year 11 Trial Papers</h2>
            <p>Original papers designed to feel like the real exam—with syllabus codes, calculator guidance, mark schemes and worked solutions.</p>
            <a class="button" href="#/trials">Explore Trial Papers</a>
          </div>
          <div class="trial-paper" aria-hidden="true">
            <div class="paper-meta"><span>IGCSE LIBRARY</span><span>0580/22</span></div>
            <hr />
            <h3>Mathematics</h3>
            <p>Paper 2 · Set 1<br />1 hour 30 minutes</p>
            <hr />
            <strong>Answer all questions.</strong>
          </div>
        </div>
      </section>

    </div>
  `;
}

function subjectCard(subject) {
  const comingSoon = subject.status === "coming-soon";
  const tag = comingSoon ? "article" : "a";
  return `
    <${tag} class="subject-card ${comingSoon ? "coming-soon" : ""}" ${comingSoon ? "" : `href="#/materials?subject=${encodeURIComponent(subject.name)}"`}>
      <div class="subject-card-top">
        <div class="subject-symbol" aria-hidden="true">${escapeHtml(subject.symbol)}</div>
        ${comingSoon ? '<span class="status">Coming soon</span>' : ""}
      </div>
      <h3>${escapeHtml(subject.name)}</h3>
      <p>${escapeHtml(subject.description)}</p>
    </${tag}>
  `;
}

function materialSubjectNames() {
  if (materialSubjects) {
    const { stage, year } = state.filters;
    return materialSubjects.filter((subject) => window.SiteValidation.materialSubjectAvailable(subject, stage, year)).map((subject) => ({
        value: subject.name, label: window.SiteValidation.materialSubjectLabel(subject, stage || window.SiteValidation.materialStageForYear(year)),
      }));
  }
  return [...new Set([
    ...subjects.filter((subject) => subject.status === "available").map((subject) => subject.name),
    ...resources.map((resource) => resource.subject),
  ])];
}

function applyRouteFilters(params) {
  for (const key of ["query", "stage", "year", "subject"]) {
    state.filters[key] = params.get(key) || "";
  }
}

function syncMaterialFilters() {
  const { route, params } = getRoute();
  if (!["materials", "chapters"].includes(route) && !(route === "pricing" && !state.subscriptionsEnabled)) return;
  params.delete("material");
  for (const key of ["query", "stage", "year", "subject"]) {
    if (state.filters[key]) params.set(key, state.filters[key]);
    else params.delete(key);
  }
  const search = params.toString();
  history.replaceState(history.state, "", `#/${route}${search ? `?${search}` : ""}`);
}

function renderMaterials(params) {
  applyRouteFilters(params);
  const subjectFilter = materialSubjects
    ? window.SiteValidation.findMaterialSubject(materialSubjects, state.filters.subject)?.name || state.filters.subject
    : state.filters.subject;
  const filtered = resources.filter((item) => {
    if (materialSubjects && !window.SiteValidation.materialSubjectEnabled(materialSubjects, item)) return false;
    const query = state.filters.query.toLowerCase();
    const subject = materialSubjects ? window.SiteValidation.findMaterialSubject(materialSubjects, item.subject) : null;
    return (
      (!query ||
        `${item.title} ${item.subject} ${subject?.code || ""} ${item.topic} ${item.type}`.toLowerCase().includes(query)) &&
      (!state.filters.stage || item.stage === state.filters.stage) &&
      (!state.filters.year || item.year === state.filters.year) &&
      (!subjectFilter || (subject?.name || item.subject) === subjectFilter)
    );
  });
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>Find the right material for today.</h1>
        <p>Browse by year, subject or resource type. ${state.subscriptionsEnabled ? "Plan prices remain visible before sign-in." : "View samples and one-time prices before buying."}</p>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="filter-bar" aria-label="Material filters">
          <div class="field">
            <label for="material-search">Search title or topic</label>
            <input class="input" id="material-search" type="search" value="${escapeHtml(state.filters.query)}" placeholder="Try algebra or electricity" data-filter="query" />
          </div>
          ${selectFilter("stage", "Key stage", ["KS3", "KS4"])}
          ${selectFilter("year", "Year group", window.SiteValidation?.materialYears(state.filters.stage) || ["Year 7", "Year 8", "Year 9", "Year 10", "Year 11"])}
          ${selectFilter("subject", "Subject", materialSubjectNames())}
        </div>
        <div class="section-heading">
          <div>
            <h2>${filtered.length} ${filtered.length === 1 ? "resource" : "resources"}</h2>
            <p>Read page 1 and the top half of page 2. ${state.subscriptionsEnabled ? "Your plan unlocks the full materials it includes." : "Buy individual materials to unlock the full documents."}</p>
          </div>
          <button class="button secondary small" type="button" data-action="clear-filters">Clear filters</button>
        </div>
        ${state.filters.subject || !state.subscriptionsEnabled ? renderChapterBrowser(filtered) : ""}
        ${
          filtered.length
            ? `<div class="resource-grid">${filtered.map((item) => {
              const subject = materialSubjects && window.SiteValidation.findMaterialSubject(materialSubjects, item.subject);
              return resourceCard(subject ? { ...item, subject: window.SiteValidation.materialSubjectLabel(subject, item.stage) } : item);
            }).join("")}</div>`
            : `<div class="empty-state"><h3>No materials match those filters</h3><p>Clear one or more filters to see other resources.</p><button class="button" data-action="clear-filters">Show all materials</button></div>`
        }
      </section>
    </div>
  `;
}

function selectFilter(key, label, options) {
  return `
    <div class="field">
      <label for="filter-${key}">${label}</label>
      <select class="select" id="filter-${key}" data-filter="${key}">
        <option value="">All</option>
        ${options.map((option) => typeof option === "string"
          ? `<option ${state.filters[key] === option ? "selected" : ""}>${escapeHtml(option)}</option>`
          : `<option value="${escapeHtml(option.value)}" ${state.filters[key] === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
      </select>
    </div>
  `;
}

function materialIsIncluded(item) {
  if (inactiveCustomer()) return false;
  if (state.user?.role === "customer" && state.chapters.resourceIds.includes(Number(item.id))) return true;
  if (state.user?.role !== "customer" || !subscriptionIsCurrent() ||
      !plans.some((plan) => plan.id === state.subscription.planId)) return false;
  const planId = state.subscription.planId;
  return planId === "complete" || (planId === "ks3" && item.stage === "KS3") ||
    (planId === "ks4" && item.stage === "KS4");
}

function materialViewerButton(item, { small = false } = {}) {
  const full = materialIsIncluded(item);
  return `<button class="button ${small ? "small" : ""}" type="button" data-action="open-viewer" data-resource="${item.id}" data-access="${full ? "full" : "sample"}" ${item.hasPdf ? "" : "disabled"}>${item.hasPdf ? full ? "Open in viewer" : "View sample" : "PDF not uploaded yet"}</button>`;
}

function renderSampleMaterials(items = resources) {
  if (!items.length) return "";
  return `<section class="sample-materials" aria-labelledby="sample-materials-title">
    <div class="section-heading"><div><h2 id="sample-materials-title">Sample materials</h2><p>Read page 1 and the top half of page 2. ${state.subscriptionsEnabled ? "Subscribe or buy available chapters to unlock the rest." : "Purchase available materials to unlock the rest."}</p></div></div>
    <div class="library-list">${items.map((item) => `<article class="library-item">
      <span class="file-icon">PDF</span><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.stage)} · ${escapeHtml(item.year)} · ${escapeHtml(item.subject)}</p></div>
      ${materialViewerButton(item, { small: true })}
    </article>`).join("")}</div></section>`;
}

function resourceCard(item) {
  return `
    <article class="resource-card">
      <div class="tag-row">
        <span class="tag ${item.stage === "KS4" ? "teal" : ""}">${escapeHtml(item.stage)}</span>
        <span class="tag">${escapeHtml(item.year)}</span>
        <span class="tag ${item.type === "Trial Paper" ? "yellow" : ""}">${escapeHtml(item.type)}</span>
      </div>
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.description)}</p>
      <p><strong>${escapeHtml(item.subject)}</strong> · ${escapeHtml(item.topic)}${item.answers ? " · Answers included" : ""}</p>
      ${
        item.code
          ? `<p><small>${escapeHtml(item.code)} · ${escapeHtml(item.session)}<br />${escapeHtml(item.paper)} · ${escapeHtml(item.calculator)}</small></p>`
          : ""
      }
      <div class="resource-actions">${materialViewerButton(item)}
        <button class="button secondary small" type="button" data-action="preview-resource" data-resource="${item.id}">View details</button>
        ${chapterAvailable(item) && !materialIsIncluded(item) ? `<span class="resource-cart-price">${invoiceMoney(Math.round(item.chapterPrice * 100), "myr")}</span>${materialCartButton(item, { small: true })}` : ""}
      </div>
    </article>
  `;
}

function renderTrials() {
  const trialPapers = resources.filter((item) => item.type === "Trial Paper");
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>Practise the exam before exam day.</h1>
        <p>Original Year 11 papers with clear exam details, mark schemes and worked solutions.</p>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="resource-grid">${trialPapers.map(resourceCard).join("")}</div>
      </section>
      <section class="section" style="padding-top:0">
        <div class="note-card">
          <h2>${state.subscriptionsEnabled ? "Included in KS4 and Complete plans" : "Choose the papers you need"}</h2>
          <p>${state.subscriptionsEnabled ? "The same paper can appear here, under KS4 and under Year 11 without creating duplicate products or files." : "Browse available papers and their one-time prices. You can read a sample before buying."}</p>
          <a class="button" href="#/${state.subscriptionsEnabled ? "pricing" : "chapters?stage=KS4&year=Year%2011"}">${state.subscriptionsEnabled ? "Compare plans" : "View purchase options"}</a>
        </div>
      </section>
    </div>
  `;
}

function renderPricing(params = new URLSearchParams()) {
  if (!state.subscriptionsEnabled) return renderChapters(params, { shop: true });
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>One library. Choose the years you need.</h1>
        <p>Every plan includes secure online access, answers and new materials as they are published.</p>
      </header>
      <section class="section" style="padding-top:24px">
        ${renderPlanStatus()}
        <div class="billing-switch" aria-label="Billing frequency">
          <button class="${state.billing === "monthly" ? "active" : ""}" data-action="billing" data-billing="monthly">Monthly</button>
          <button class="${state.billing === "annual" ? "active" : ""}" data-action="billing" data-billing="annual">Annual${annualDiscountPercent > 0 ? ` · save ${annualDiscountPercent}%` : ""}</button>
        </div>
        <div class="plan-grid">
          ${plans.map(planCard).join("")}
        </div>
        <aside class="chapter-promo" aria-labelledby="chapter-promo-title">
          <div><h2 id="chapter-promo-title">Only need a chapter or two?</h2>
            <p>Choose individual chapters at their listed prices. Pay once, with no subscription.</p></div>
          <a class="button secondary" href="#/chapters">Buy individual chapters</a>
        </aside>
      </section>
      <section class="section" style="padding-top:0">
        <div class="prose">
          <h2>How access works</h2>
          <p>Once Stripe confirms payment to the server, your plan opens in My Library. This can take a few moments. Monthly plans renew each month; annual plans renew after 12 months. Manage payment details or cancel future billing from your account. Access continues until the paid period ends.</p>
        </div>
      </section>
    </div>
  `;
}

function chapterVisible(item) {
  return item.hasPdf && (!materialSubjects || window.SiteValidation.materialSubjectEnabled(materialSubjects, item));
}

function chapterAvailable(item) {
  return Boolean(item && chapterVisible(item) && item.published !== false && item.chapterEnabled === true &&
    Number.isSafeInteger(Math.round(item.chapterPrice * 100)) && item.chapterPrice >= 2);
}

function materialCartKey(user = state.user) {
  return `igcse-material-cart:${user?.role === "customer" ? user.id : "guest"}`;
}

function readMaterialCart(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved?.version !== 1 || !Array.isArray(saved.items)) return [];
    const unique = new Map();
    for (const item of saved.items) {
      if (!item || !Number.isSafeInteger(item.id) || item.id < 1 || unique.has(item.id)) continue;
      unique.set(item.id, { id: item.id, unitAmount: Number.isSafeInteger(item.unitAmount) &&
        item.unitAmount >= 200 && item.unitAmount <= 99999999 ? item.unitAmount : null });
      if (unique.size === 50) break;
    }
    return [...unique.values()];
  } catch { return []; }
}

function saveMaterialCart() {
  if (state.user && state.user.role !== "customer") return;
  try {
    localStorage.setItem(materialCartKey(), JSON.stringify({
      version: 1, items: state.chapterSelected.map((id) => ({ id, unitAmount: state.cartQuotes[id] ?? null })),
    }));
  } catch { /* The cart still works in memory if browser storage is unavailable. */ }
}

function restoreMaterialCart({ mergeGuest = false, guestItems = [] } = {}) {
  const items = new Map();
  if (!state.user || state.user.role === "customer") {
    for (const item of readMaterialCart(materialCartKey())) items.set(item.id, item.unitAmount);
    if (mergeGuest && state.user?.role === "customer") {
      for (const item of readMaterialCart(materialCartKey(null))) items.set(item.id, item.unitAmount);
      for (const item of guestItems) items.set(item.id, item.unitAmount);
      try { localStorage.removeItem(materialCartKey(null)); } catch {}
    }
  }
  const saved = [...items.entries()].slice(0, 50);
  state.chapterSelected = saved.map(([id]) => id);
  state.cartQuotes = Object.fromEntries(saved);
  state.cartReviewStatus = "idle";
  state.cartReviewError = "";
  saveMaterialCart();
}

function pruneIncludedCart() {
  if (state.user?.role !== "customer") return;
  const included = (id) => state.chapters.resourceIds.includes(id) ||
    materialIsIncluded(resources.find((item) => item.id === id) || {});
  const remaining = state.chapterSelected.filter((id) => !included(id));
  if (remaining.length === state.chapterSelected.length) return;
  state.chapterSelected = remaining;
  state.cartQuotes = Object.fromEntries(remaining.map((id) => [id, state.cartQuotes[id] ?? null]));
  saveMaterialCart();
}

function materialCartRows() {
  return state.chapterSelected.map((id) => {
    const item = resources.find((resource) => resource.id === id);
    const available = chapterAvailable(item) && !materialIsIncluded(item || {});
    const currentAmount = available ? Math.round(item.chapterPrice * 100) : null;
    const unitAmount = state.cartQuotes[id] ?? null;
    return { id, item, available, unitAmount, currentAmount, changed: available && unitAmount !== currentAmount };
  });
}

function addMaterialToCart(id) {
  const item = resources.find((resource) => resource.id === Number(id));
  if (state.user && state.user.role !== "customer" || state.chapterLoading ||
      state.chapters.pending || state.user?.role === "customer" && !state.plansReady) return false;
  if (!chapterAvailable(item) || materialIsIncluded(item)) {
    showToast("This material is already included in your account or is not available to buy.");
    return false;
  }
  if (state.chapterSelected.includes(item.id)) { showToast("This material is already in your cart."); return false; }
  if (state.chapterSelected.length >= 50) { showToast("You can add up to 50 materials per order."); return false; }
  state.chapterSelected.push(item.id);
  state.cartQuotes[item.id] = Math.round(item.chapterPrice * 100);
  state.cartReviewStatus = "idle";
  saveMaterialCart();
  showToast("Added to cart.");
  return true;
}

function materialCartButton(item, { small = false } = {}) {
  if (state.user?.role === "customer" && !state.plansReady && !state.plansLoading && !state.plansError) setTimeout(refreshPlanStatus, 0);
  const classes = `button secondary${small ? " small" : ""} add-to-cart`;
  const included = materialIsIncluded(item);
  const owned = state.user?.role === "customer" && state.chapters.resourceIds.includes(item.id);
  if (included) return `<button class="${classes}" type="button" disabled>${owned ? "Purchased" : "Included in your subscription"}</button>`;
  if (state.chapterSelected.includes(item.id)) return `<a class="${classes} in-cart" href="#/cart" data-cart-material="${item.id}">In cart ${icon("chevron")}</a>`;
  const blocked = !chapterAvailable(item) || state.chapterLoading || state.chapters.pending ||
    state.user && (state.user.role !== "customer" || !state.plansReady);
  return `<button class="${classes}" type="button" data-action="add-to-cart" data-resource="${item.id}" data-cart-material="${item.id}" ${blocked ? "disabled" : ""}>${state.user?.role === "customer" && !state.plansReady ? "Checking access…" : "Add to cart"}</button>`;
}

function renderChapterPending() {
  const pending = state.chapters.pending;
  if (!pending) return "";
  return `<div class="chapter-pending" role="status"><h3>${pending.status === "processing" ? "Payment confirmation pending" : "You have a checkout in progress"}</h3>
    <p>${escapeHtml(pending.items.map((item) => item.title).join(", "))}</p><p>Quoted total: ${invoiceMoney(pending.total, "myr")}. This checkout keeps its original prices.</p>
    <div class="chapter-actions">${pending.status === "processing" ? "" : `<button class="button small" type="button" data-action="resume-chapter-checkout" ${state.chapterLoading ? "disabled" : ""}>Continue checkout</button><button class="button secondary small" type="button" data-action="cancel-chapter-checkout" ${state.chapterLoading ? "disabled" : ""}>Cancel checkout</button>`}
    <button class="button secondary small" type="button" data-action="refresh-chapters" ${state.chapterLoading ? "disabled" : ""}>Check payment status</button></div></div>`;
}

async function refreshCartReview() {
  if (state.cartReviewStatus === "loading") return false;
  const userId = state.user?.id;
  state.cartReviewStatus = "loading";
  state.cartReviewError = "";
  render({ preserveScroll: true });
  try {
    await loadCatalog();
    if (state.user?.id !== userId) return false;
    if (state.user?.role === "customer") await refreshPlanStatus();
    if (state.user?.id !== userId) return false;
    pruneIncludedCart();
    state.cartReviewStatus = "ready";
    return state.user?.role !== "customer" || state.plansReady;
  } catch {
    if (state.user?.id === userId) {
      state.cartReviewStatus = "error";
      state.cartReviewError = "We could not check the latest prices. Try again before paying.";
    }
    return false;
  } finally {
    if (state.user?.id === userId) render({ preserveScroll: true });
  }
}

function acceptCartPrices() {
  if (state.cartReviewStatus !== "ready" || state.chapterLoading || state.chapters.pending) return;
  for (const row of materialCartRows()) if (row.available) state.cartQuotes[row.id] = row.currentAmount;
  saveMaterialCart();
  render({ preserveScroll: true });
  showToast("Updated prices accepted. Review your total before checkout.");
}

function renderCart() {
  if (inactiveCustomer()) return renderAccountLifecycle();
  if (state.user && state.user.role !== "customer") return `<div class="page-shell"><section class="section"><div class="empty-state"><h1>Customer cart</h1><p>Sign in with a customer account to purchase materials.</p><a class="button secondary" href="#/materials">Browse materials</a></div></section></div>`;
  if (state.cartReviewStatus === "idle") setTimeout(() => { if (getRoute().route === "cart") void refreshCartReview(); }, 0);
  const rows = materialCartRows();
  const total = rows.reduce((sum, row) => sum + (row.currentAmount ?? 0), 0);
  const changed = rows.some((row) => row.changed);
  const unavailable = rows.some((row) => !row.available);
  const pending = state.chapters.pending;
  const checking = state.cartReviewStatus === "loading" || state.cartReviewStatus === "idle" ||
    state.user?.role === "customer" && (!state.plansReady || state.plansLoading);
  const locked = state.chapterLoading || Boolean(pending);
  const blocked = !rows.length || changed || unavailable || checking || locked || state.cartReviewStatus !== "ready";
  return `<div class="page-shell cart-page">
    <header class="page-header"><h1 id="cart-title" tabindex="-1">Your cart</h1><p>Choose what you need. One payment, no recurring charge.</p></header>
    <section class="section cart-section" style="padding-top:24px">
      <a class="profile-back-link" href="#/chapters">Continue browsing materials</a>
      ${renderChapterPending()}
      ${state.cartReviewError || state.plansError ? `<div class="cart-notice" role="alert"><p>${escapeHtml(state.cartReviewError || state.plansError)}</p><button class="button secondary small" type="button" data-action="refresh-cart" ${checking || locked ? "disabled" : ""}>Check prices and access again</button></div>` : ""}
      ${rows.length ? `<div class="cart-layout"><div class="cart-items" aria-label="Materials in your cart">
        <div class="cart-list-heading"><h2>${rows.length} ${rows.length === 1 ? "material" : "materials"}</h2><button class="button ghost small" type="button" data-action="clear-chapter-selection" ${locked ? "disabled" : ""}>Clear cart</button></div>
        ${rows.map((row) => `<article class="cart-item${!row.available ? " unavailable" : ""}" data-cart-row="${row.id}">
          <span class="file-icon" aria-hidden="true">PDF</span>
          <div class="cart-item-copy"><h3>${escapeHtml(row.item?.title || "Material no longer available")}</h3>
            ${row.item ? `<p>${escapeHtml(row.item.year)} · ${escapeHtml(row.item.subject)}</p>` : ""}
            <small>${row.available ? "1 copy · One-time purchase" : "Unavailable for purchase. Remove this item to continue."}</small>
            ${row.changed ? `<p class="cart-price-change">${row.unitAmount === null ? "Confirm current price" : `Price changed from ${invoiceMoney(row.unitAmount, "myr")}`} to ${invoiceMoney(row.currentAmount, "myr")}.</p>` : ""}
          </div>
          <div class="cart-item-actions"><strong>${row.available ? invoiceMoney(row.currentAmount, "myr") : "Unavailable"}</strong>
            <button class="button ghost small" type="button" data-action="remove-cart-item" data-resource="${row.id}" aria-label="Remove ${escapeHtml(row.item?.title || "unavailable material")} from cart" ${locked ? "disabled" : ""}>Remove</button>
          </div></article>`).join("")}
      </div><aside class="cart-summary" aria-labelledby="cart-summary-title"><h2 id="cart-summary-title">Order summary</h2>
        <p>${rows.length} individual ${rows.length === 1 ? "material" : "materials"}</p>
        <div class="cart-total"><span>Total</span><strong>${invoiceMoney(total, "myr")}</strong></div>
        <p class="secure-note">One-time payment in Malaysian Ringgit. Each material is listed separately at checkout and on your invoice.</p>
        ${unavailable ? '<p class="cart-price-change" role="alert">Remove unavailable materials before checking out. Their prices are excluded from the total.</p>' : ""}
        ${changed ? `<div class="cart-price-review" role="alert"><p>Some prices have changed. Review the updated prices above before accepting.</p><button class="button secondary" type="button" data-action="accept-cart-prices" ${checking || locked ? "disabled" : ""}>Accept updated prices</button></div>` : ""}
        <button class="button cart-checkout" type="button" data-action="buy-chapters" ${blocked ? "disabled" : ""}>${checking ? "Checking prices and access…" : state.chapterLoading ? "Please wait…" : state.user ? `Checkout · ${invoiceMoney(total, "myr")}` : "Sign in to checkout"}</button>
        <p class="secure-note">${checking ? "Checking the latest prices before you pay." : "Secure payment through Stripe. Paid materials appear in My Library after payment confirmation."}${state.staging.stripeMode !== "live" ? " Stripe sandbox: no real money is charged." : ""}</p>
      </aside></div>` : `<div class="empty-state"><h2>Your cart is empty</h2><p>${pending ? "You can continue your existing checkout above." : "Add individual materials while browsing. Purchased materials are available in My Library."}</p><a class="button" href="#/chapters">Browse materials</a></div>`}
    </section></div>`;
}

function chapterPurchaseUrl(item) {
  const resource = resources.find((resource) => resource.id === item.id) || item;
  return `#/chapters?stage=${encodeURIComponent(resource.stage)}&year=${encodeURIComponent(resource.year)}&subject=${encodeURIComponent(resource.subject)}&material=${resource.id}`;
}

function renderChapterBrowser(items) {
  if (state.user?.role === "customer" && !state.plansReady && !state.plansLoading && !state.plansError) setTimeout(refreshPlanStatus, 0);
  const available = items.filter((item) => chapterVisible(item) && item.chapterEnabled === true);
  const chapterYears = [...new Set(available.map((item) => item.year))]
    .sort((left, right) => left.localeCompare(right, "en", { numeric: true }));
  const chosen = materialCartRows();
  const total = chosen.reduce((sum, row) => sum + (row.unitAmount ?? row.currentAmount ?? 0), 0);
  const stage = state.filters.stage || window.SiteValidation.materialStageForYear(state.filters.year);
  const relevantPlans = plans.filter((plan) => !stage || plan.id === stage.toLowerCase());
  return `<section class="chapter-browser${state.subscriptionsEnabled ? "" : " individual-only"}" aria-label="${state.subscriptionsEnabled ? "Subscription or individual chapters" : "Individual materials"}">
    ${state.subscriptionsEnabled ? `<div class="chapter-subscription">
      <h2>Access the full library</h2>
      <p>${items.filter(chapterVisible).length} uploaded ${items.filter(chapterVisible).length === 1 ? "chapter or material" : "chapters and materials"} in this selection. A subscription includes all published materials in its key stage, not just individually priced chapters.</p>
      ${relevantPlans.map((plan) => `<div class="chapter-plan-option"><h3>${escapeHtml(plan.name)}</h3><p><span class="chapter-price">${invoiceMoney(Math.round(plan.monthly * 100), "myr")}</span> per month</p>
        <button class="button secondary small" type="button" data-action="select-plan" data-plan="${escapeHtml(plan.id)}" data-billing="monthly">${subscriptionBlocksCheckout() ? "View your subscription" : `Subscribe to ${escapeHtml(plan.name)}`}</button></div>`).join("")}
      <p class="secure-note">Subscriptions renew automatically until cancelled.</p>
    </div>` : ""}
    <div class="chapter-single">
      <h2>${state.subscriptionsEnabled ? "Buy individual chapters" : "Choose your materials"}</h2><p>Add the materials you need to your cart, then review them before paying. One payment, no recurring charge, and no access expiry.</p>
      ${state.plansError ? `<p role="alert">${escapeHtml(state.plansError)}</p><button class="button secondary small" data-action="refresh-plans">Check access again</button>` : ""}
      ${renderChapterPending()}
      <div class="chapter-options">${available.length ? chapterYears.map((year, index) => {
        const yearChapters = available.filter((item) => item.year === year);
        return `<section class="chapter-year-group" aria-labelledby="chapter-year-${index}">
          <h3 id="chapter-year-${index}">${escapeHtml(year)}<span>${yearChapters.length} ${yearChapters.length === 1 ? "chapter" : "chapters"}</span></h3>
          ${yearChapters.map((item) => {
        const included = materialIsIncluded(item);
        return `<article class="chapter-option" data-chapter-material="${item.id}">
          <div class="chapter-option-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.year)} · ${escapeHtml(item.subject)}${included ? " · Available in My Library" : ""}</small></div>
          <div class="chapter-option-actions"><span class="chapter-price">${invoiceMoney(Math.round(item.chapterPrice * 100), "myr")}</span>${materialCartButton(item, { small: true })}</div></article>`;
          }).join("")}
        </section>`;
      }).join("") : `<p class="chapter-empty">Individual chapters are not available for this selection yet. You can still browse samples${state.subscriptionsEnabled ? " or choose a subscription" : " or try another year or subject"}.</p>`}</div>
      <div class="chapter-cart"><p><strong>${chosen.length} ${chosen.length === 1 ? "material" : "materials"} in cart</strong><span>${invoiceMoney(total, "myr")}</span></p>
        ${chosen.length ? '<p class="secure-note">Your cart includes materials added under other years, subjects and filters. Review all items and current prices before paying.</p>' : ""}
        <a class="button" href="#/cart">View cart${chosen.length ? ` · ${chosen.length}` : ""}</a>
        <p class="secure-note">Read online and print for personal use. Original PDF downloads are not provided.${state.staging.stripeMode !== "live" ? " Stripe sandbox: no real money is charged." : ""}</p>
      </div>
    </div>
  </section>`;
}

function renderChapters(params, { shop = false } = {}) {
  applyRouteFilters(params);
  const selectedMaterial = params.get("material");
  const items = resources.filter((item) => chapterVisible(item) &&
    (!selectedMaterial || String(item.id) === selectedMaterial) &&
    (!state.filters.stage || item.stage === state.filters.stage) &&
    (!state.filters.year || item.year === state.filters.year) &&
    (!state.filters.subject || item.subject === state.filters.subject));
  return `<div class="page-shell"><header class="page-header"><h1>${shop ? "Buy the materials you need." : "A little more focused."}</h1><p>${state.subscriptionsEnabled ? "Choose a subscription for the full library, or buy only the chapters you need." : "Choose by year and subject. Pay once and find your purchases in My Library."}</p></header>
    <section class="section" style="padding-top:24px"><a class="profile-back-link" href="#/${shop ? "materials" : "pricing"}">${shop ? "Browse sample materials" : state.subscriptionsEnabled ? "Back to Plans" : "See all materials for sale"}</a>
      ${state.user?.role === "customer" && (state.subscription || state.checkout) ? renderPlanStatus() : ""}
      <div class="filter-bar chapter-filters">${selectFilter("stage", "Key stage", ["KS3", "KS4"])}
        ${selectFilter("year", "Year group", window.SiteValidation.materialYears(state.filters.stage))}
        ${selectFilter("subject", "Subject", materialSubjectNames())}</div>
      ${selectedMaterial ? '<p class="admin-content-note">Showing your selected material. <a href="#/chapters">See all materials for sale</a></p>' : ""}
      ${renderChapterBrowser(items)}
    </section></div>`;
}

async function refreshChapters() {
  if (state.user?.role !== "customer" || inactiveCustomer() || state.chapterLoading) return;
  const userId = state.user.id;
  state.chapterLoading = true;
  try {
    const result = await api("/api/account/chapters");
    if (state.user?.id !== userId) return;
    state.chapters = result.chapters;
    pruneIncludedCart();
    state.invoices = null;
    state.invoicesError = "";
  } finally {
    if (state.user?.id === userId) {
      state.chapterLoading = false;
      render({ preserveScroll: true });
    }
  }
}

async function startChapterCheckout(resume = false) {
  if (inactiveCustomer()) {
    go("reactivate-account");
    return;
  }
  if (!state.user) {
    if (!state.chapterSelected.length) { showToast("Add at least one material to your cart."); return; }
    saveMaterialCart();
    try { localStorage.setItem("igcse-pending-chapters", JSON.stringify(state.chapterSelected)); } catch {}
    go("signin");
    return;
  }
  if (state.user.role !== "customer" || state.chapterLoading || state.plansLoading || state.cartReviewStatus === "loading") return;
  if (state.user.emailVerificationRequired) {
    go("verify-email");
    showToast("Verify your email before paying. Your cart is saved.");
    return;
  }
  const userId = state.user.id;
  state.chapterLoading = true;
  render({ preserveScroll: true });
  try {
    if (resume) await refreshPlanStatus();
    else if (!await refreshCartReview()) return;
    if (!state.plansReady || state.user?.id !== userId) return;
    const pending = state.chapters.pending;
    const rows = materialCartRows();
    if (!resume && pending) {
      showToast("Continue or cancel your existing checkout before starting another payment.");
      return;
    }
    if (!resume && rows.some((row) => !row.available || row.changed)) {
      showToast("Review your cart. Accept updated prices or remove unavailable materials before paying.");
      return;
    }
    const items = resume && pending ? pending.items : resume ? [] :
      rows.map((row) => ({ id: row.id, unitAmount: row.unitAmount }));
    if (!items.length) { showToast("Add at least one available material to your cart."); return; }
    const result = await api("/api/payments/chapters/checkout", { method: "POST", body: JSON.stringify({
      resourceIds: items.map((item) => item.id), quote: items.map((item) => ({ id: item.id, unitAmount: item.unitAmount })),
    }) });
    if (state.user?.id !== userId) return;
    const url = new URL(result.url);
    if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com") throw new Error("The checkout address could not be verified.");
    window.location.assign(result.url);
  } catch (error) {
    if (state.user?.id === userId) {
      showToast(error.message);
      if (error.code === "EMAIL_VERIFICATION_REQUIRED") {
        go("verify-email");
        return;
      }
      await loadCatalog().catch(() => {
        state.cartReviewStatus = "error";
        state.cartReviewError = "We could not check the latest prices. Try again before paying.";
      });
    }
  } finally {
    if (state.user?.id === userId) {
      state.chapterLoading = false;
      await refreshChapters().catch((error) => showToast(error.message));
    }
  }
}

function renderChapterSuccess(params) {
  if (state.user?.role !== "customer") return `<div class="page-shell"><section class="section"><h1>Sign in to check your purchase</h1><a class="button" href="#/signin">Sign in</a></section></div>`;
  const id = params.get("order") || "";
  const order = state.chapters.orders.find((item) => item.id === id);
  if (state.chapterPoll.id !== id) state.chapterPoll = { id, count: 0 };
  const paid = order?.status === "paid";
  const ended = ["refunded", "expired"].includes(order?.status);
  if (!paid && !ended && state.chapterPoll.count < 20 && !state.chapterLoading) {
    state.chapterPoll.count++;
    setTimeout(() => { if (getRoute().route === "chapter-success") void refreshChapters().catch(() => {}); }, 1200);
  }
  return `<div class="page-shell"><section class="section"><div class="success-panel">
    <h1>${paid ? "Your chapters are ready." : ended ? "This purchase is not active." : "Checking your chapter payment."}</h1>
    <p>${paid ? "Your purchased chapters and invoice are in My Library. This was a one-time payment, not a subscription." :
      ended ? "Open My Library to check your purchases, or contact the owner for help." : "Access opens only after a verified payment confirmation reaches the website. Please do not pay again."}</p>
    <div class="chapter-actions"><a class="button" href="#/library">Open My Library</a><button class="button secondary" data-action="refresh-chapters">Check payment status</button></div>
  </div></section></div>`;
}

function renderPurchasedChapters() {
  if (!state.plansReady && !state.plansLoading && !state.plansError) setTimeout(refreshPlanStatus, 0);
  const items = state.chapters.resources;
  return `<section class="purchased-chapters dashboard-card"><div class="section-heading"><div><h2>Purchased chapters</h2><p>One-time purchases. Access does not depend on a subscription.</p></div><a class="button secondary small" href="#/chapters">Browse chapters</a></div>
    ${items.length ? `<div class="library-list">${items.map((item) => `<article class="library-item"><span class="file-icon">PDF</span><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.year)} · ${escapeHtml(item.subject)}</p></div>${materialViewerButton(item, { small: true })}</article>`).join("")}</div>` : '<p>No purchased chapters yet.</p>'}
    ${state.chapters.pending ? '<p class="secure-note">You have a chapter checkout awaiting completion or payment confirmation. <a href="#/chapters">Check your purchase</a>.</p>' : ""}
  </section>`;
}

function planCard(plan) {
  const annual = state.billing === "annual";
  const price = annual ? plan.annual : plan.monthly;
  const customer = state.user?.role === "customer";
  const blocked = customer && subscriptionBlocksCheckout();
  const current = blocked && state.subscription.planId === plan.id;
  const checking = customer && !state.plansReady;
  const pending = customer && Boolean(state.checkout);
  const button = blocked
    ? current && subscriptionIsCurrent() ? '<a class="button" href="#/library">Open My Library</a>'
      : state.user.stripeCustomerId ? '<button class="button secondary" type="button" data-action="payment-details">Manage subscription</button>'
      : '<a class="button secondary" href="#/contact">Contact the owner</a>'
    : `<button class="button ${plan.featured ? "" : "secondary"}" type="button" data-action="select-plan" data-plan="${plan.id}" ${checking || pending ? "disabled" : ""}>${checking ? "Check subscription first" : pending ? "Checkout already started" : `Choose ${escapeHtml(plan.name)}`}</button>`;
  return `
    <article class="plan-card ${plan.featured ? "featured" : ""} ${current ? "current-plan" : ""}">
      ${current ? `<span class="plan-ribbon">${subscriptionIsCurrent() ? "Your current plan" : "Your plan"}</span>` : plan.featured ? '<span class="plan-ribbon">Most popular</span>' : ""}
      <h3>${escapeHtml(plan.name)}</h3>
      <p>${escapeHtml(plan.years)}</p>
      <div class="price-amount">RM${price.toLocaleString()}<small>/${annual ? "year" : "month"}</small></div>
      ${annual ? `<p>${annualDiscountPercent > 0 ? `<strong>Save RM${(Math.round((plan.monthly * 12 - plan.annual) * 100) / 100).toLocaleString("en-MY", { maximumFractionDigits: 2 })}</strong> each year` : "Billed once each year"}</p>` : "<p>Cancel future billing at any time</p>"}
      <ul class="feature-list">${plan.features.map((feature) => `<li>${escapeHtml(feature)}</li>`).join("")}</ul>
      ${button}
    </article>
  `;
}

function tutorTextAttributes(field, formats) {
  const style = formats?.[field];
  if (!style) return "";
  const classes = ["tutor-formatted"];
  if (["normal", "bold"].includes(style.weight)) classes.push(`tutor-weight-${style.weight}`);
  if (["small", "large"].includes(style.size)) classes.push(`tutor-size-${style.size}`);
  if (["left", "center", "right"].includes(style.align)) classes.push(`tutor-align-${style.align}`);
  if (style.italic === true) classes.push("tutor-italic");
  if (style.underline === true) classes.push("tutor-underline");
  return ` class="${classes.join(" ")}"`;
}

function tutorTextContent(value, field, formats) {
  const items = Array.isArray(value) ? value : String(value || "").split(/\r?\n/);
  if (tuitionListFields.includes(field) && formats?.[field]?.list === "bullet") {
    return `<ul class="tuition-text-list">${items.filter((item) => String(item).trim()).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
  }
  return escapeHtml(Array.isArray(value) ? value.join(", ") : value);
}

function tutorsForSubject(subject) {
  const key = String(subject || "").trim().toLowerCase();
  return tuitionTutors.filter((tutor) => (tutor.subjects || []).some((name) =>
    name.trim().toLowerCase() === key));
}

function renderTuitionPaper(tutors, subject, formats = tuitionTextFormats, preview = false) {
  const headingId = preview ? "tuition-preview-heading" : "tuition-profiles-heading";
  return `<section class="tuition-profiles" aria-labelledby="${headingId}">
            <h2 id="${headingId}"${tutorTextAttributes("heading", formats)}>About the Tutor</h2>
            <hr class="tuition-paper-divider" />
            ${tutors.length ? tutors.map((tutor) => `
              <article class="tuition-tutor-card">
                <div class="tuition-tutor-heading">
                  ${tutor.photoUrl ? `<img class="tuition-tutor-photo" src="${escapeHtml(tutor.photoUrl)}" alt="${escapeHtml(tutor.name)}" width="88" height="88" loading="lazy" />` : `<span class="tuition-tutor-initials" aria-hidden="true">${escapeHtml(tutor.initials || "")}</span>`}
                  <div><h3${tutorTextAttributes("name", formats)}>${escapeHtml(tutor.name)}</h3><p${tutorTextAttributes("role", formats)}>${escapeHtml(tutor.role || "Tutor")}</p></div>
                </div>
                <dl class="tuition-tutor-details">
                  <dt${tutorTextAttributes("labels", formats)}>Subjects taught</dt><dd${tutorTextAttributes("subjects", formats)}>${tutorTextContent(tutor.subjects, "subjects", formats)}</dd>
                  ${tutor.yearGroups?.length ? `<dt${tutorTextAttributes("labels", formats)}>Year groups taught</dt><dd${tutorTextAttributes("yearGroups", formats)}>${tutorTextContent(tutor.yearGroups, "yearGroups", formats)}</dd>` : ""}
                  ${tutor.qualifications ? `<dt${tutorTextAttributes("labels", formats)}>Qualifications</dt><dd${tutorTextAttributes("qualifications", formats)}>${tutorTextContent(tutor.qualifications, "qualifications", formats)}</dd>` : ""}
                  ${tutor.experience ? `<dt${tutorTextAttributes("labels", formats)}>Experience</dt><dd${tutorTextAttributes("experience", formats)}>${tutorTextContent(tutor.experience, "experience", formats)}</dd>` : ""}
                </dl>
                ${preview ? "" : `<a class="button tuition-request-button" href="#/request?subject=${encodeURIComponent(subject)}&amp;tutorId=${encodeURIComponent(tutor.id)}" aria-label="Request ${escapeHtml(subject)} tuition with ${escapeHtml(tutor.name)}">Request this tutor</a>`}
              </article>
            `).join("") : `<div class="tuition-tutor-card tuition-tutor-empty"><p${tutorTextAttributes("empty", formats)}>Tutor details for ${escapeHtml(subject)} will be added soon.</p><p${tutorTextAttributes("empty", formats)}>You can still send an enquiry to confirm availability.</p></div>`}
          </section>`;
}

function renderTuition(params) {
  const subject = params.get("subject") || "Mathematics";
  const tutors = tutorsForSubject(subject);
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>${escapeHtml(subject)} tuition enquiries.</h1>
        <p>Discuss the student’s needs with a tutor and confirm subject coverage and availability.</p>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="feature-panel tuition-panel">
          <div>
            <h2>How lessons work</h2>
            <p>Share the subject, year group and preferred times. The library will confirm subject coverage, availability and lesson arrangements directly with the parent or adult contact.</p>
            ${tutors.length ? '<button class="button" type="button" data-action="view-tuition-profiles">Choose a tutor below</button>' : `<a class="button" href="#/request?subject=${encodeURIComponent(subject)}">Request ${escapeHtml(subject)} tuition</a>`}
          </div>
          ${renderTuitionPaper(tutors, subject)}
        </div>
      </section>
    </div>
  `;
}

function requestTutorOptions(subject, selectedId = "") {
  const matchingTutors = tutorsForSubject(subject);
  return `<option value="">${matchingTutors.length ? "Choose a tutor" : subject ? "No tutor profiles available yet" : "Choose a subject first"}</option>` +
    matchingTutors.map((tutor) => `<option value="${escapeHtml(tutor.id)}" ${tutor.id === selectedId ? "selected" : ""}>${escapeHtml(tutor.name)}</option>`).join("");
}

function requestTutorHelp(subject, unavailableSelection = false) {
  if (unavailableSelection) return "That tutor is not available for this subject. Choose another tutor, or send a general enquiry if none are listed.";
  if (!subject) return "Choose a subject to see its tutors.";
  return tutorsForSubject(subject).length
    ? "Read the tutor profiles first, then choose the tutor you would like."
    : "No tutors are listed for this subject yet. You can still send a general enquiry.";
}

function updateRequestTutorChoice(form) {
  const subject = form.querySelector('[name="subject"]').value;
  const select = form.querySelector('[name="tutorId"]');
  const matchingTutors = tutorsForSubject(subject);
  const selectedId = matchingTutors.some((tutor) => tutor.id === select.value) ? select.value : "";
  select.innerHTML = requestTutorOptions(subject, selectedId);
  select.value = selectedId;
  select.disabled = matchingTutors.length === 0;
  select.required = matchingTutors.length > 0;
  form.querySelector("#request-tutor-help").textContent = requestTutorHelp(subject);
  const link = form.querySelector("#request-tutor-profiles");
  link.hidden = !subject;
  link.href = `#/tuition?subject=${encodeURIComponent(subject)}`;
}

function renderRequest(params) {
  const draft = state.tutorRequestDraft || {};
  const requestedSubject = params.has("subject") ? params.get("subject") : draft.subject || "";
  const requestSubjects = [...new Set([
    ...subjects.filter((item) => item.status === "available").map((item) => item.name),
    ...resources.map((item) => item.subject),
    ...tuitionTutors.flatMap((tutor) => tutor.subjects || []),
  ])];
  const subject = requestSubjects.find((name) => name.trim().toLowerCase() === requestedSubject.trim().toLowerCase()) ||
    (requestedSubject === "Other" ? "Other" : "");
  const matchingTutors = tutorsForSubject(subject);
  const requestedTutor = params.has("tutorId") ? params.get("tutorId") : draft.tutorId || "";
  const selectedId = matchingTutors.some((tutor) => tutor.id === requestedTutor) ? requestedTutor : "";
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>Tell us what support would help.</h1>
        <p>Send an enquiry to the library to confirm availability and the next steps.</p>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="form-layout">
          <aside class="note-card">
            <h2>What happens next?</h2>
            <p>Read the tutor profiles for your subject and choose a tutor. The library reviews your request, then contacts you about availability and lesson arrangements.</p>
            <p><strong>This form does not take payment or confirm a lesson.</strong></p>
          </aside>
          <form class="form-card" id="tutor-request-form">
            <div class="form-grid">
              <div class="field">
                <label for="contact-name">Parent or adult contact name</label>
                <input class="input" id="contact-name" name="name" autocomplete="name" value="${escapeHtml(draft.name || "")}" required />
              </div>
              <div class="field">
                <label for="contact-email">Email</label>
                <input class="input" id="contact-email" name="email" type="email" autocomplete="email" value="${escapeHtml(draft.email || "")}" required />
              </div>
              <div class="field">
                <label for="contact-phone">Phone number <span>(optional)</span></label>
                <input class="input" id="contact-phone" name="phone" autocomplete="tel" value="${escapeHtml(draft.phone || "")}" />
              </div>
              <div class="field">
                <label for="student-year">Student year group</label>
                <select class="select" id="student-year" name="year" required>
                  <option value="">Choose a year</option>
                  ${["Year 7", "Year 8", "Year 9", "Year 10", "Year 11"].map((year) => `<option ${draft.year === year ? "selected" : ""}>${year}</option>`).join("")}
                </select>
              </div>
              <div class="field">
                <label for="request-subject">Subject</label>
                <select class="select" id="request-subject" name="subject" required>
                  <option value="">Choose a subject</option>
                  ${requestSubjects.map((item) => `<option value="${escapeHtml(item)}" ${item === subject ? "selected" : ""}>${escapeHtml(item)}</option>`).join("")}
                  <option value="Other" ${subject === "Other" ? "selected" : ""}>Other — describe in notes</option>
                </select>
              </div>
              <div class="field">
                <label for="request-tutor">Preferred tutor</label>
                <select class="select" id="request-tutor" name="tutorId" aria-describedby="request-tutor-help" ${matchingTutors.length ? "required" : "disabled"}>
                  ${requestTutorOptions(subject, selectedId)}
                </select>
                <small id="request-tutor-help" aria-live="polite">${requestTutorHelp(subject, Boolean(requestedTutor && !selectedId))}</small>
                <a class="request-profile-link" id="request-tutor-profiles" href="#/tuition?subject=${encodeURIComponent(subject)}" ${subject ? "" : "hidden"}>View tutor profiles for this subject</a>
              </div>
              <div class="field full">
                <label for="preferred-time">Preferred days and times</label>
                <input class="input" id="preferred-time" name="time" placeholder="For example, Tuesdays after 6pm" value="${escapeHtml(draft.time || "")}" required />
              </div>
              <div class="field full">
                <label for="request-notes">Anything else we should know? <span>(required for “Other”; otherwise optional)</span></label>
                <textarea class="textarea" id="request-notes" name="notes" placeholder="Current topics, exam goals or learning preferences">${escapeHtml(draft.notes || "")}</textarea>
              </div>
              <div class="field full">
                <button class="button" type="submit">Send tutor request</button>
              </div>
            </div>
          </form>
        </div>
      </section>
    </div>
  `;
}

const applicationSubjects = ["Mathematics", "Additional Mathematics", "Physics", "Science"];
const applicationYears = ["Year 7", "Year 8", "Year 9", "Year 10", "Year 11"];

function renderTutorApplication() {
  return `
    <div class="page-shell tutor-application-page">
      <header class="page-header">
        <h1>Be a tutor</h1>
        <p>Share what you teach and how you help students learn.</p>
      </header>
      <section class="section application-section">
        <div class="form-layout">
          <aside class="note-card application-note">
            <h2>Bring your teaching to the library.</h2>
            <p>We support students from Year 7 to Year 11 with learning materials and tuition.</p>
            <h3>What happens next?</h3>
            <p>Send your application. The owner will review your qualifications, experience and teaching preferences, then contact you about the next steps.</p>
            <p>Applying does not create a tutor account or publish a profile. If approved, the owner can publish your teaching details and optional photo on tuition pages. Your contact details and CV stay private.</p>
          </aside>
          <form class="form-card" id="tutor-application-form">
            <div class="form-grid">
              <div class="field full"><label for="application-name">Full name <span>(required)</span></label><input class="input" id="application-name" name="name" autocomplete="name" maxlength="100" required /></div>
              <div class="field"><label for="application-email">Email address <span>(required)</span></label><input class="input" id="application-email" name="email" type="email" autocomplete="email" maxlength="254" aria-describedby="application-email-help" required /><small id="application-email-help">Use a valid email address, such as name@example.com.</small></div>
              <div class="field"><label for="application-phone">Phone number <span>(required)</span></label><input class="input" id="application-phone" name="mobileNumber" type="tel" autocomplete="tel" maxlength="30" placeholder="+60 12 345 6789" aria-describedby="application-phone-help" required /><small id="application-phone-help">Use 7–15 digits. Spaces, hyphens and area-code brackets are allowed. A country code may start with +.</small></div>
              <div class="field full"><label for="application-qualifications">Qualifications <span>(required)</span></label><textarea class="textarea" id="application-qualifications" name="qualifications" maxlength="5000" rows="4" placeholder="Your qualifications, institutions and relevant training" required></textarea></div>
              <div class="field full"><label for="application-experience">Experience <span>(required)</span></label><textarea class="textarea" id="application-experience" name="experience" maxlength="5000" rows="4" placeholder="Your teaching experience and approach to supporting students" required></textarea></div>
              <fieldset class="application-choices field full" aria-required="true"><legend>Subjects taught <span>(required; choose at least one)</span></legend><div class="application-choice-grid">
                ${applicationSubjects.map((subject) => `<label><input type="checkbox" name="subjects" value="${escapeHtml(subject)}" /><span>${escapeHtml(subject)}</span></label>`).join("")}
              </div></fieldset>
              <fieldset class="application-choices field full" aria-required="true"><legend>Year groups taught <span>(required; choose at least one)</span></legend><div class="application-choice-grid application-years">
                ${applicationYears.map((year) => `<label><input type="checkbox" name="yearGroups" value="${year}" /><span>${year}</span></label>`).join("")}
              </div></fieldset>
              <div class="field full"><label for="application-photo">Profile photo <span>(optional)</span></label><input class="input file-input" id="application-photo" name="profilePhoto" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" /><small>JPG or PNG, up to 2 MB. Only the owner can view your photo.</small></div>
              <div class="field full"><label for="application-resume">Resume / CV <span>(required)</span></label><input class="input file-input" id="application-resume" name="resume" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /><small>PDF, DOC or DOCX, up to 5 MB. Your CV is stored privately.</small></div>
              <div class="application-trap" aria-hidden="true"><label for="application-website">Leave this empty</label><input id="application-website" name="website" tabindex="-1" autocomplete="off" /></div>
              <label class="application-consent field full"><input type="checkbox" name="consent" required /><span>I agree that IGCSE Library can use these details and files to review my application and contact me about it. (Required)</span></label>
              <p class="password-message password-error application-form-message" id="application-error" role="alert" hidden></p>
              <div class="field full"><button class="button" type="submit">Send application</button><small id="application-progress" role="status">All fields except the profile photo are required. You do not need an account to apply.</small></div>
            </div>
          </form>
        </div>
      </section>
    </div>`;
}

function renderSignIn(params) {
  const signup = params.get("mode") === "signup";
  return `
    <div class="auth-wrap">
      <section class="auth-card">
        <h1>${signup ? "Create your account" : "Welcome back"}</h1>
        <p>${signup ? "Keep your purchases, invoices and learning materials in one account." : "Sign in to open My Library or your tutor dashboard."}</p>
        ${state.google.enabled ? `${renderGoogleButton("signin")}<div class="auth-divider"><span>or use email</span></div>` : ""}
        <form id="auth-form">
          ${
            signup
              ? `<div class="field"><label for="auth-name">Your name</label><input class="input" id="auth-name" name="name" autocomplete="name" required /></div>`
              : ""
          }
          <div class="field">
            <label for="auth-email">Email address</label>
            <input class="input" id="auth-email" name="email" type="email" autocomplete="email" required />
          </div>
          <div class="field">
            <label for="auth-password">Password</label>
            <input class="input" id="auth-password" name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" required />
          </div>
          <button class="button" type="submit">${signup ? "Create account" : "Sign in"}</button>
          ${signup ? "" : '<a class="password-recovery-link" href="#/forgot-password">Forgot password?</a>'}
        </form>
        <p>${signup ? "Already have an account?" : "New to IGCSE Library?"} <a href="#/signin${signup ? "" : "?mode=signup"}">${signup ? "Sign in" : "Create an account"}</a></p>
      </section>
    </div>
  `;
}

function clearPasswordRecovery() {
  state.passwordRecovery = {
    busy: false, email: "", message: "", error: "", token: "",
    invalidLink: false, complete: false, revision: state.passwordRecovery.revision + 1,
  };
}

function passwordRecoveryLinks() {
  return `<div class="password-recovery-actions">
    <a class="button secondary" href="#/signin">Back to sign in</a>
    <a class="profile-back-link" href="#/admin">Admin sign-in</a>
  </div>`;
}

function renderForgotPassword() {
  const recovery = state.passwordRecovery;
  return `<div class="auth-wrap"><section class="auth-card password-recovery-card">
    <h1>Forgot password?</h1>
    <p>Enter your account email address. If it belongs to an eligible account, we’ll email you a password-reset link.</p>
    <form id="forgot-password-form" aria-busy="${recovery.busy}">
      <div class="field"><label for="recovery-email">Email address</label>
        <input class="input" id="recovery-email" name="email" type="email" autocomplete="email" maxlength="254" value="${escapeHtml(recovery.email)}" required ${recovery.busy ? "disabled" : ""} />
      </div>
      ${recovery.message ? `<p class="verification-feedback" role="status" tabindex="-1" id="recovery-feedback">${escapeHtml(recovery.message)}</p>` : ""}
      ${recovery.error ? `<p class="password-error" role="alert" tabindex="-1" id="recovery-error">${escapeHtml(recovery.error)}</p>` : ""}
      <button class="button" type="submit" ${recovery.busy ? "disabled" : ""}>${recovery.busy ? "Sending…" : recovery.message ? "Send another link" : "Send reset link"}</button>
    </form>
    <p class="password-recovery-help">Reset links work once and expire after 30 minutes. Check your spam folder too.</p>
    <p class="password-recovery-help">If you use Google, continue signing in with Google.</p>
    ${passwordRecoveryLinks()}
  </section></div>`;
}

function capturePasswordResetToken(params) {
  if (!params.has("token")) return;
  const token = params.get("token") || "";
  clearPasswordRecovery();
  state.passwordRecovery.token = /^[a-f0-9]{64}$/.test(token) && params.getAll("token").length === 1 ? token : "";
  state.passwordRecovery.invalidLink = !state.passwordRecovery.token;
  // Keep the secret in memory only, out of address-bar history and referrers.
  if (getRoute().route === "reset-password") window.history?.replaceState(null, "", "#/reset-password");
}

function renderResetPassword(params) {
  capturePasswordResetToken(params);
  const recovery = state.passwordRecovery;
  const usable = /^[a-f0-9]{64}$/.test(recovery.token);
  return `<div class="auth-wrap"><section class="auth-card password-recovery-card">
    <h1>${recovery.complete ? "Password reset" : "Choose a new password"}</h1>
    ${recovery.complete
      ? `<p class="verification-feedback" role="status" tabindex="-1" id="recovery-feedback">${escapeHtml(recovery.message || "Your password has been reset. Sign in with your new password.")}</p><p>Your previous sign-in sessions have ended. Sign in again to continue.</p>`
      : usable
        ? "<p>Choose a password with 15–128 characters. This link works once and expires after 30 minutes.</p>"
        : '<p class="password-error" role="alert">This reset link is incomplete, expired or no longer available. Open the latest email or request a new link.</p>'}
    ${recovery.error ? `<p class="password-error" role="alert" tabindex="-1" id="recovery-error">${escapeHtml(recovery.error)}</p>` : ""}
    ${usable && !recovery.complete ? `<form id="reset-password-form" aria-busy="${recovery.busy}">
      <div class="field"><label for="recovery-password">New password</label>
        <input class="input" id="recovery-password" name="newPassword" type="password" autocomplete="new-password" minlength="15" maxlength="128" aria-describedby="recovery-password-help" required ${recovery.busy ? "disabled" : ""} />
        <small id="recovery-password-help">Use 15–128 characters. A phrase with several words is easy to remember.</small>
      </div>
      <div class="field"><label for="recovery-confirm">Confirm new password</label>
        <input class="input" id="recovery-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="15" maxlength="128" required ${recovery.busy ? "disabled" : ""} />
      </div>
      <button class="button" type="submit" ${recovery.busy ? "disabled" : ""}>${recovery.busy ? "Saving…" : "Save new password"}</button>
    </form>` : ""}
    ${!recovery.complete ? '<p><a class="password-recovery-link" href="#/forgot-password">Request a new reset link</a></p>' : ""}
    ${passwordRecoveryLinks()}
  </section></div>`;
}

async function requestPasswordReset(form) {
  const recovery = state.passwordRecovery;
  if (recovery.busy) return;
  const email = (form.elements.namedItem("email")?.value || "").trim().toLowerCase();
  recovery.email = email;
  recovery.message = "";
  recovery.error = "";
  if (email.length > 254 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email)) {
    recovery.error = "Enter a valid email address.";
    render({ preserveScroll: true });
    document.querySelector("#recovery-email")?.focus?.();
    return;
  }
  const revision = recovery.revision;
  recovery.busy = true;
  render({ preserveScroll: true });
  try {
    const result = await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
    if (state.passwordRecovery.revision !== revision) return;
    recovery.message = result.message || "If that email belongs to an eligible account, we’ll send a password-reset link. Check your inbox and spam folder.";
  } catch (error) {
    if (state.passwordRecovery.revision === revision) recovery.error = error.message;
  } finally {
    if (state.passwordRecovery.revision === revision) {
      recovery.busy = false;
      if (getRoute().route === "forgot-password") {
        render({ preserveScroll: true });
        document.querySelector(recovery.error ? "#recovery-error" : "#recovery-feedback")?.focus?.();
      }
    }
  }
}

async function resetForgottenPassword(form) {
  const recovery = state.passwordRecovery;
  if (recovery.busy || recovery.complete) return;
  const token = recovery.token;
  const newPassword = form.elements.namedItem("newPassword")?.value || "";
  const confirmPassword = form.elements.namedItem("confirmPassword")?.value || "";
  recovery.error = "";
  if (!/^[a-f0-9]{64}$/.test(token)) {
    recovery.invalidLink = true;
    recovery.error = "Request a new password-reset link.";
    render({ preserveScroll: true });
    return;
  }
  if (newPassword.length < 15 || newPassword.length > 128 || confirmPassword !== newPassword) {
    recovery.error = confirmPassword !== newPassword ? "The passwords do not match." : "Use a password between 15 and 128 characters.";
    render({ preserveScroll: true });
    document.querySelector(confirmPassword !== newPassword ? "#recovery-confirm" : "#recovery-password")?.focus?.();
    return;
  }
  const revision = recovery.revision;
  recovery.busy = true;
  render({ preserveScroll: true });
  try {
    const result = await api("/api/auth/reset-password", {
      method: "POST", body: JSON.stringify({ token, newPassword, confirmPassword }),
    });
    // Resetting never creates a session. Drop cached private account data too.
    state.user = null;
    clearCustomerAccess();
    state.adminData = null;
    state.staffData = null;
    state.homepageDraft = null;
    state.websitePageDrafts = {};
    state.materialSubjectDrafts = {};
    state.materialPublicationDraft = null;
    state.maintenanceDraft = null;
    state.maintenanceDirty = false;
    state.emailTemplateDraft = null;
    state.emailTemplateDefaults = null;
    state.emailTemplateTest = null;
    state.emailTemplateFeedback = "";
    state.emailTemplateError = "";
    state.verificationMessage = "";
    state.verificationError = "";
    state.verificationComplete = false;
    state.checkout = null;
    state.chapters = { resourceIds: [], resources: [], orders: [], pending: null };
    state.accountLifecycleNotice = null;
    state.accountLifecycleError = "";
    if (state.passwordRecovery.revision !== revision) return;
    recovery.token = "";
    recovery.complete = true;
    recovery.message = result.message || "Your password has been reset. Sign in with your new password.";
    form.reset?.();
  } catch (error) {
    if (state.passwordRecovery.revision === revision) {
      recovery.error = error.message;
      if (error.code === "PASSWORD_RESET_INVALID" || error.field === "token") {
        recovery.token = "";
        recovery.invalidLink = true;
      }
    }
  } finally {
    if (state.passwordRecovery.revision === revision) {
      recovery.busy = false;
      if (getRoute().route === "reset-password") {
        render({ preserveScroll: true });
        document.querySelector(recovery.error ? "#recovery-error" : "#recovery-feedback")?.focus?.();
      }
    }
  }
}

function emailVerificationRequired() {
  return state.user?.role === "customer" && state.user.emailVerificationRequired === true;
}

function renderVerificationNotice() {
  if (!emailVerificationRequired()) return "";
  return `<aside class="email-verification-notice" aria-label="Email verification">
    <div><strong>Verify your email before your first purchase</strong><p>Confirm ${escapeHtml(state.user.email)} using the verification email. You can keep browsing while you check your inbox.</p></div>
    <a class="button secondary small" href="#/verify-email">Verify email</a>
  </aside>`;
}

function renderEmailVerification(params) {
  const token = params.get("token") || "";
  const validToken = /^[a-f0-9]{64}$/.test(token);
  const pending = emailVerificationRequired();
  const completed = state.verificationComplete && !token;
  return `<div class="auth-wrap"><section class="auth-card email-verification-card">
    <h1>${completed ? "Email verified" : validToken ? "Verify your email" : pending ? "Check your inbox" : "Email verification"}</h1>
    ${completed ? pending
      ? `<p>The address in this link is confirmed. Your signed-in account (${escapeHtml(state.user.email)}) still needs verification. Use the email sent to that address.</p>`
      : '<p>Your email address has been confirmed. You can continue with your account.</p>' :
      validToken ? "<p>Confirm your email address to finish setting up your account. This link works once and expires after 24 hours.</p>" :
        pending ? `<p>Open the verification email sent to <strong>${escapeHtml(state.user.email)}</strong> and select Verify my email.</p><p>Check your spam folder too. Each link expires after 24 hours.</p>` :
          state.user?.role === "customer" ? '<p>Your account does not need this step. You can continue to My Library or keep browsing.</p>' :
            '<p>Sign in to your account to request another verification email, or open the latest link in your inbox.</p>'}
    ${token && !validToken ? '<p class="password-error" role="alert">This verification link is incomplete. Open the complete link in your email or request another one.</p>' : ""}
    ${state.verificationMessage ? `<p class="verification-feedback" role="status">${escapeHtml(state.verificationMessage)}</p>` : ""}
    ${state.verificationError ? `<p class="password-error" role="alert">${escapeHtml(state.verificationError)}</p>` : ""}
    ${validToken && !completed ? `<form id="email-verification-form"><input type="hidden" name="token" value="${escapeHtml(token)}"><button class="button" type="submit" ${state.verificationBusy ? "disabled" : ""}>${state.verificationBusy ? "Verifying…" : "Verify my email"}</button></form>` : ""}
    <div class="verification-actions">
      ${pending ? `<button class="button secondary" type="button" data-action="resend-verification" ${state.verificationBusy ? "disabled" : ""}>${state.verificationBusy ? "Please wait…" : "Resend verification email"}</button>` : ""}
      ${state.user?.role === "customer" ? '<a class="button secondary" href="#/library">My Library</a>' : '<a class="button secondary" href="#/signin">Sign in</a>'}
      <a class="profile-back-link" href="#/materials">Keep browsing</a>
    </div>
  </section></div>`;
}

async function resendVerification() {
  if (!emailVerificationRequired() || state.verificationBusy) return;
  const userId = state.user.id;
  state.verificationBusy = true;
  state.verificationMessage = "";
  state.verificationError = "";
  render({ preserveScroll: true });
  try {
    const result = await api("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({}) });
    if (state.user?.id !== userId) return;
    if (result.verification?.required === false) {
      state.user.emailVerificationRequired = false;
      state.user.emailVerified = true;
    }
    state.verificationMessage = result.message || "Check your inbox for a verification email.";
  } catch (error) {
    if (state.user?.id === userId) state.verificationError = error.message;
  } finally {
    state.verificationBusy = false;
    if (state.user?.id === userId) render({ preserveScroll: true });
  }
}

async function verifyEmail(form) {
  if (state.verificationBusy) return;
  const token = form.elements.namedItem("token")?.value || "";
  state.verificationBusy = true;
  state.verificationMessage = "";
  state.verificationError = "";
  render({ preserveScroll: true });
  try {
    const result = await api("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) });
    if (result.user?.id === state.user?.id && result.user) state.user = result.user;
    state.verificationComplete = result.verified === true;
    state.verificationMessage = result.message || "Your email address has been verified.";
  } catch (error) {
    state.verificationError = error.message;
  } finally {
    // The one-time token stays out of browser storage and is removed from the URL.
    if (getRoute().route === "verify-email" && getRoute().params.get("token") === token) {
      window.history?.replaceState(null, "", "#/verify-email");
    }
    state.verificationBusy = false;
    render({ preserveScroll: true });
  }
}

function renderGoogleButton(intent) {
  return `<div class="google-signin-root" data-google-intent="${intent}">
    <div class="google-button"></div>
    <p class="google-feedback" role="status" aria-live="polite"></p>
    <button class="button secondary small google-retry" type="button" hidden>Retry Google sign-in</button>
  </div>`;
}

function completeCustomerSignIn(result) {
  const guestItems = !state.user ? state.chapterSelected.map((id) => ({ id, unitAmount: state.cartQuotes[id] ?? null })) : [];
  resetInvoices();
  resetPlanStatus();
  state.tutorRequestDraft = null;
  state.user = result.user;
  state.accountLifecycleNotice = null;
  state.accountLifecycleError = "";
  if (inactiveCustomer() || result.needsAccountReactivation) {
    clearCustomerAccess();
    state.adminData = null;
    state.staffData = null;
    closeModal();
    go("reactivate-account");
    showToast("Your account is deactivated.");
    return;
  }
  state.verificationMessage = result.verification?.message || "";
  state.verificationError = "";
  state.verificationComplete = false;
  state.emailTemplateDraft = null;
  state.emailTemplateDefaults = null;
  state.emailTemplateTest = null;
  state.emailTemplateMode = "verification";
  state.emailTemplateFeedback = "";
  state.emailTemplateError = "";
  state.subscription = result.subscription;
  state.adminData = null;
  state.materialSubjectDrafts = {};
  state.materialPublicationDraft = null;
  state.staffData = null;
  let pending = null, billing = "monthly", chapterCart = null;
  try {
    pending = localStorage.getItem("igcse-pending-plan");
    billing = localStorage.getItem("igcse-pending-billing") || "monthly";
    chapterCart = JSON.parse(localStorage.getItem("igcse-pending-chapters") || "null");
  } catch {}
  restoreMaterialCart({ mergeGuest: true, guestItems });
  if (state.user.role === "customer" && Array.isArray(chapterCart)) {
    if (!state.chapterSelected.length) {
      state.chapterSelected = [...new Set(chapterCart.filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 50);
      saveMaterialCart();
    }
  }
  try { localStorage.removeItem("igcse-pending-chapters"); } catch {}
  go(state.user.role === "tutor" ? "tutor-dashboard" : emailVerificationRequired() ? "verify-email" :
    state.user.role === "customer" && (Array.isArray(chapterCart) || state.chapterSelected.length) ? "cart" : pending && state.subscriptionsEnabled ? `checkout?plan=${encodeURIComponent(pending)}&billing=${encodeURIComponent(billing)}` :
      result.created ? "profile" : "library");
  showToast(emailVerificationRequired() ? "Check your inbox to verify your email." :
    result.created ? "Your account is ready. Complete your profile when you can." : `Signed in as ${state.user.name}.`);
}

function renderCheckout(params) {
  if (inactiveCustomer()) return renderAccountLifecycle();
  if (!state.subscriptionsEnabled) {
    return `<div class="page-shell"><section class="section"><h1>Buy materials without a subscription.</h1><p>New subscriptions are not available right now. Choose individual materials and pay once.</p><a class="button" href="#/pricing">Buy materials</a></section></div>`;
  }
  const planId = params.get("plan") || localStorage.getItem("igcse-pending-plan") || "ks4";
  const plan = plans.find((item) => item.id === planId);
  const billing = params.get("billing") || localStorage.getItem("igcse-pending-billing") || state.billing;
  if (!plan || !["monthly", "annual"].includes(billing)) {
    return `<div class="page-shell"><section class="section"><h1>Choose an available plan</h1><a class="button" href="#/pricing">View plans</a></section></div>`;
  }
  const testMode = state.staging.stripeMode !== "live";
  const price = billing === "annual" ? plan.annual : plan.monthly;
  if (!state.user || state.user.role !== "customer") {
    localStorage.setItem("igcse-pending-plan", plan.id);
    localStorage.setItem("igcse-pending-billing", billing);
    setTimeout(() => go("signin"), 0);
    return "";
  }
  if (emailVerificationRequired()) {
    return `<div class="page-shell"><section class="section"><h1>Verify your email before paying</h1><p>Your plan selection is saved. Confirm your email address, then return to checkout.</p><a class="button" href="#/verify-email">Verify email</a><a class="profile-back-link" href="#/pricing">Back to Plans</a></section></div>`;
  }
  const subscriptionStatus = renderPlanStatus();
  if (!state.plansReady || subscriptionBlocksCheckout() || state.checkout) {
    return `<div class="page-shell"><header class="page-header"><h1>Check your subscription</h1><p>Each account has one subscription at a time.</p></header><section class="section">${subscriptionStatus}<a class="profile-back-link" href="#/pricing">Back to Plans</a></section></div>`;
  }
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>Review and start your subscription.</h1>
        <p>Check the plan, billing frequency and renewal terms before payment.</p>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="checkout-layout">
          <form class="form-card" id="checkout-form" data-plan="${plan.id}" data-billing="${billing}">
            <span class="staging-badge">${state.staging.stripeConfigured ? testMode ? "Stripe sandbox" : "Secure Stripe checkout" : "Stripe setup needed"}</span>
            <h2 style="font-size:2rem">Start subscription</h2>
            <p>${
              state.staging.stripeConfigured
                ? "Continue to Stripe's hosted checkout. Enter card details only on Stripe."
                : state.staging.allowStagingActivation ? "This is a no-payment demo, not a Stripe payment." : "Add the Stripe sandbox keys and webhook secret to the private .env file, then restart the website."
            }</p>
            <div class="note-card checkout-note">
              <strong>${escapeHtml(state.user.name)}</strong>
              <p>${escapeHtml(state.user.email)}</p>
              <p>${testMode ? "Sandbox testing takes no real payment. Access opens only after Stripe confirms payment to the server." : "This is a recurring subscription. Stripe securely handles the payment."}</p>
            </div>
            <button class="button" type="submit" ${!state.staging.stripeConfigured && !state.staging.allowStagingActivation ? "disabled" : ""}>${
              state.staging.stripeConfigured
                ? `${testMode ? "Test Stripe checkout" : "Continue to Stripe"} · RM${price.toLocaleString()}`
                : state.staging.allowStagingActivation ? `Activate no-payment demo · RM${price.toLocaleString()}` : "Test Stripe checkout — setup needed"
            }</button>
            ${testMode ? `<p class="secure-note">On Stripe's test page, use <code>4242 4242 4242 4242</code>, a future expiry date and any 3-digit CVC. Never use a real card for testing.</p>` : ""}
          </form>
          <aside class="summary-card order-summary">
            <h2 style="font-size:2rem">Order summary</h2>
            <div class="summary-row"><span>Plan</span><strong>${plan.name}</strong></div>
            <div class="summary-row"><span>Coverage</span><strong>${plan.years}</strong></div>
            <div class="summary-row"><span>Billing</span><strong>${billing === "annual" ? "Every 12 months" : "Every month"}</strong></div>
            <div class="summary-row total"><span>Due today</span><span>RM${price.toLocaleString()}</span></div>
            <p class="secure-note">Renews automatically at RM${price.toLocaleString()} ${billing === "annual" ? "each year" : "each month"} until cancelled.</p>
          </aside>
        </div>
      </section>
    </div>
  `;
}

function renderLibrary() {
  if (inactiveCustomer()) return renderAccountLifecycle();
  if (!state.user || state.user.role !== "customer") {
    setTimeout(() => go("signin"), 0);
    return "";
  }
  if (!subscriptionIsCurrent()) {
    const expired = state.subscription &&
      new Date(state.subscription.currentPeriodEnd).getTime() <= Date.now();
    return `
      <div class="page-shell">
        <header class="page-header"><h1>My Library</h1><p>Manage your learning materials and personal details.</p></header>
        <section class="section" style="padding-top:24px">
          <div class="empty-state"><h2>${expired ? "Your subscription has ended" : state.subscriptionsEnabled ? "No active subscription" : "Your learning materials"}</h2><p>${expired ? `Your last paid period ended on ${formatDate(state.subscription.currentPeriodEnd)}. ` : ""}${state.chapters.resources.length ? `Your purchased chapters remain available below.${state.subscriptionsEnabled ? " A subscription is optional." : ""}` : state.subscriptionsEnabled ? "Choose a plan or buy individual chapters to open learning materials." : "Read a sample, choose the materials you need and buy them with a one-time payment."}</p><a class="button" href="#/pricing">${state.subscriptionsEnabled ? "Compare plans" : "Buy materials"}</a></div>
          ${renderPurchasedChapters()}
          ${renderSampleMaterials(resources.filter((item) => !materialIsIncluded(item)))}
          ${renderInvoiceHistory()}
          ${renderProfileSummary()}
        </section>
      </div>
    `;
  }
  const plan = plans.find((item) => item.id === state.subscription.planId);
  const allowed = resources.filter(materialIsIncluded);
  return `
    <div class="page-shell">
      <header class="page-header">
        <h1>${escapeHtml(state.user.name.split(" ")[0])}'s Library</h1>
        <p>Open materials securely in the online viewer. Printing is available, but direct downloads are not.</p>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="account-layout">
          <aside class="profile-panel">
            <div class="subscription-card">
              <span class="status ${state.subscription.status === "past_due" ? "draft" : "active"}">${capitalize(state.subscription.status.replace("_", " "))}</span>
              <h2 style="font-size:2.2rem;margin-top:20px">${escapeHtml(plan?.name || "Library plan")}</h2>
              <p>${escapeHtml(plan?.years || "")}</p>
              <div class="subscription-countdown">
                <span>Time left in your paid period</span>
                <strong data-subscription-countdown>${countdownText(state.subscription.currentPeriodEnd)}</strong>
                <small>${state.subscription.cancelAtPeriodEnd ? "Access ends when this countdown reaches zero." : "Your plan renews automatically unless you cancel."}</small>
              </div>
              <div class="subscription-meta">
                <div><small>Billing</small>${state.subscription.billing === "annual" ? "Annual" : "Monthly"}</div>
                <div><small>${state.subscription.cancelAtPeriodEnd ? "Access until" : "Next payment"}</small>${formatDate(state.subscription.currentPeriodEnd)}</div>
              </div>
              ${state.subscription.cancelAtPeriodEnd ? '<p class="secure-note">Renewal is cancelled at the end of this period.</p>' : ""}
            </div>
            <div class="summary-card" style="margin-top:18px">
              <h3>Billing</h3>
              <button class="button secondary small" type="button" data-action="show-invoices">View invoices</button>
              <button class="button secondary small" type="button" data-action="payment-details">Update payment details</button>
              <button class="button danger small" style="margin-top:10px" type="button" data-action="cancel-subscription">Cancel future billing</button>
            </div>
            ${renderProfileSummary()}
          </aside>
          <div>
            <div class="section-heading"><div><h2>Your materials</h2><p>${allowed.length} ${allowed.length === 1 ? "resource" : "resources"} included in your plan.</p></div></div>
            <div class="library-list">
              ${allowed
                .map(
                  (item) => `
                    <article class="library-item">
                      <span class="file-icon">PDF</span>
                      <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.year)} · ${escapeHtml(item.subject)} · ${escapeHtml(item.type)}</p></div>
                      ${materialViewerButton(item, { small: true })}
                    </article>
                  `,
                )
                .join("")}
            </div>
          </div>
        </div>
        ${renderPurchasedChapters()}
        ${renderSampleMaterials(resources.filter((item) => !materialIsIncluded(item)))}
        ${renderInvoiceHistory()}
      </section>
    </div>
  `;
}

function subscriptionIsCurrent() {
  if (inactiveCustomer()) return false;
  return state.subscription &&
    ["active", "trialing", "past_due"].includes(state.subscription.status) &&
    new Date(state.subscription.currentPeriodEnd).getTime() > Date.now();
}

function countdownText(end) {
  const remaining = new Date(end).getTime() - Date.now();
  if (!Number.isFinite(remaining)) return "End date unavailable";
  if (remaining <= 0) return "Subscription ended";
  const seconds = Math.floor(remaining / 1000);
  return `${Math.floor(seconds / 86400)}d ${Math.floor(seconds / 3600) % 24}h ${Math.floor(seconds / 60) % 60}m ${seconds % 60}s`;
}

function updateCountdown() {
  document.querySelectorAll("[data-subscription-countdown]").forEach((element) => {
    element.textContent = countdownText(state.subscription?.currentPeriodEnd);
  });
  if (state.subscription && !subscriptionIsCurrent()) {
    document.querySelectorAll('[data-action="open-viewer"][data-access="full"]').forEach((button) => {
      const item = resources.find((resource) => resource.id === Number(button.dataset.resource));
      if (state.chapters.resourceIds.includes(Number(button.dataset.resource))) return;
      button.dataset.access = "sample";
      button.disabled = !item?.hasPdf;
      button.textContent = item?.hasPdf ? "View sample" : "PDF not uploaded yet";
    });
    const openViewer = document.querySelector('.viewer[data-access-mode="full"]');
    if (openViewer && !state.chapters.resourceIds.includes(Number(openViewer.dataset.resource))) {
      closeModal();
      showToast("Your paid period has ended. You can still read page 1 and the top half of page 2 as a sample.");
    }
  }
}

function renderProfileSummary() {
  return `<section class="summary-card account-profile-summary">
    <h3>Profile</h3>
    ${state.user.role === "customer" ? renderCustomerAvatar(state.user) : ""}
    <p>${escapeHtml(state.user.name)}<br />${escapeHtml(state.user.email)}</p>
    <p class="profile-hint">Keep your personal and contact details up to date.</p>
    <a class="button secondary small" href="#/profile">View and edit profile</a>
    ${state.user.hasPassword !== false ? '<a class="profile-password-link" href="#/change-password">Change password</a>' : '<p class="profile-hint">You sign in with Google.</p>'}
  </section>`;
}

function renderCustomerAvatar(user) {
  const photoUrl = /^\/api\/account\/photo\?v=[a-f0-9-]{36}$/.test(user.photoUrl || "") ? user.photoUrl : "";
  const initials = String(user.name || "").trim().split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase();
  return photoUrl
    ? `<img class="customer-avatar" src="${escapeHtml(photoUrl)}" alt="Your profile photo" width="96" height="96" />`
    : `<span class="customer-avatar customer-avatar-placeholder" aria-hidden="true">${escapeHtml(initials)}</span>`;
}

function renderCustomerPhotoForm(user) {
  return `<form id="profile-photo-form">
    <div class="customer-photo-layout">
      ${renderCustomerAvatar(user)}
      <div class="customer-photo-controls">
        <div class="field"><label for="profile-photo">Profile photo <span>(optional)</span></label>
          <input class="input file-input" id="profile-photo" name="profilePhoto" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" aria-describedby="profile-photo-help" />
          <small id="profile-photo-help">JPG or PNG, up to 2 MB. Your photo is private. ${user.photoUrl ? "Choose a new photo to replace the current one." : "You can leave this blank."}</small>
        </div>
        <div class="customer-photo-actions">
          <button class="button secondary small" type="submit">${user.photoUrl ? "Replace photo" : "Upload photo"}</button>
          ${user.photoUrl ? '<button class="button ghost small" type="button" data-action="remove-profile-photo">Remove photo</button>' : ""}
        </div>
        <p id="profile-photo-error" class="password-message password-error" role="alert" hidden></p>
        <p id="profile-photo-success" class="password-message password-success" role="status" hidden></p>
      </div>
    </div>
  </form>`;
}

async function saveCustomerPhoto(form, { remove = false } = {}) {
  const userId = state.user?.id;
  if (state.user?.role !== "customer" || form.dataset.saving === "true") return;
  const photo = new FormData(form).get("profilePhoto");
  const controls = [...form.querySelectorAll("button, input")];
  form.dataset.saving = "true";
  for (const control of controls) control.disabled = true;
  form.querySelector("#profile-photo-error").hidden = true;
  form.querySelector("#profile-photo-success").hidden = true;
  try {
    let body;
    if (!remove) {
      if (!photo?.size || photo.size > 2 * 1024 * 1024 || !/\.(?:png|jpe?g)$/i.test(photo.name) ||
          (photo.type && !["image/png", "image/jpeg"].includes(photo.type))) {
        throw new Error("Choose a JPG or PNG photo up to 2 MB.");
      }
      body = JSON.stringify({ profilePhoto: { name: photo.name, data: await fileToDataUrl(photo, "The photo could not be read.") } });
    }
    if (state.user?.id !== userId || !form.isConnected) return;
    const result = await api("/api/account/photo", { method: remove ? "DELETE" : "PUT", ...(body ? { body } : {}) });
    if (state.user?.id !== userId || !form.isConnected) return;
    state.user.photoUrl = result.user.photoUrl;
    const panel = document.querySelector("#customer-profile-photo");
    panel.innerHTML = renderCustomerPhotoForm(state.user);
    const message = panel.querySelector("#profile-photo-success");
    message.textContent = remove ? "Your profile photo has been removed." : "Your profile photo has been saved.";
    message.hidden = false;
    panel.querySelector(remove ? "#profile-photo" : "[data-action='remove-profile-photo']").focus();
  } catch (error) {
    if (state.user?.id !== userId || !form.isConnected) return;
    const message = form.querySelector("#profile-photo-error");
    message.textContent = error.message;
    message.hidden = false;
  } finally {
    form.dataset.saving = "false";
    for (const control of controls) control.disabled = false;
  }
}

function customerAccountStatus(user = state.user) {
  return user?.role === "customer" ? user.accountStatus || "active" : "active";
}

function inactiveCustomer(user = state.user) {
  return user?.role === "customer" && customerAccountStatus(user) !== "active";
}

function clearCustomerAccess() {
  state.subscription = null;
  resetPlanStatus();
  resetInvoices();
  state.chapterSelected = [];
  state.cartQuotes = {};
  state.chapterLoading = false;
  state.cartReviewStatus = "idle";
  state.cartReviewError = "";
  state.tutorRequestDraft = null;
  try {
    for (const key of ["igcse-pending-plan", "igcse-pending-billing", "igcse-pending-chapters"]) localStorage.removeItem(key);
  } catch {}
}

function renderAccountControls() {
  if (state.user?.role !== "customer" || inactiveCustomer()) return "";
  return `<section class="account-controls" aria-labelledby="account-controls-heading">
    <h3 id="account-controls-heading">Account controls</h3>
    <p>Both options cancel all subscriptions and stop future subscription billing.</p>
    <div class="account-controls-actions">
      <button class="button secondary small" type="button" data-action="request-deactivate-account">Deactivate account</button>
      <button class="button secondary small account-delete-button" type="button" data-action="request-delete-account">Delete account</button>
    </div>
    <p class="account-controls-note">Reactivation does not restart subscriptions or billing. Deletion permanently removes your account after 60 days, or earlier by the admin.</p>
  </section>`;
}

function openAccountClosure(kind) {
  if (state.user?.role !== "customer" || inactiveCustomer() || state.accountLifecycleBusy ||
      !["deactivate", "delete"].includes(kind)) return;
  const deleting = kind === "delete";
  state.accountLifecycleError = "";
  openModal(`<div class="modal-header"><h2 id="account-closure-heading">${deleting ? "Delete your account?" : "Deactivate your account?"}</h2><button class="icon-button" type="button" data-action="close-modal" aria-label="Close account confirmation">×</button></div>
    <p>Your access will stop and all subscriptions will be cancelled. There will be no future subscription renewals. This does not refund payments already made.</p>
    ${deleting
      ? "<p>Your account cannot be reactivated after this request. It will be permanently removed after 60 days, or earlier by the admin. To return, you will need to register again after removal. Private payment and accounting records are retained separately.</p>"
      : "<p>Your details and one-time purchases stay saved. You can sign in later and confirm reactivation. Subscriptions and billing will not restart automatically.</p>"}
    <p id="account-closure-error" class="password-error" role="alert" hidden></p>
    <div class="account-lifecycle-actions"><button class="button secondary" type="button" data-action="close-modal">Keep my account</button>
      <button class="button ${deleting ? "account-delete-button" : ""}" type="button" data-action="confirm-account-closure" data-kind="${kind}">${deleting ? "Request account deletion" : "Deactivate account"}</button></div>`,
  { labelledBy: "account-closure-heading" });
}

function renderAccountLifecycle() {
  const status = customerAccountStatus();
  const pending = state.user?.billingCancellationPending === true ||
    ["deactivating", "deletion_pending_billing"].includes(status);
  const deleting = ["pending_deletion", "deletion_pending_billing"].includes(status);
  if (!inactiveCustomer()) {
    return `<div class="auth-wrap"><section class="auth-card"><h1>Account reactivation</h1><p>${state.user ? "Your account is active." : "Sign in to check your account and confirm reactivation."}</p><a class="button" href="${state.user ? "#/profile" : "#/signin"}">${state.user ? "Open profile" : "Sign in"}</a></section></div>`;
  }
  return `<div class="auth-wrap"><section class="auth-card account-lifecycle-card">
    <h1>${pending ? "Finishing your account request" : deleting ? "Account deletion requested" : "Do you want to reactivate your account?"}</h1>
    <p>${pending
      ? "Your account access is stopped. Subscription cancellation is still being confirmed. You cannot reactivate or make purchases while this is processing."
      : deleting ? "Your account is waiting for permanent removal. It cannot be reactivated."
        : "Your account is deactivated. Confirm below to use it again. Your subscriptions remain cancelled and billing will not restart."}</p>
    ${state.accountLifecycleError ? `<p class="password-error" role="alert">${escapeHtml(state.accountLifecycleError)}</p>` : ""}
    <div class="account-lifecycle-actions">
      ${pending ? `<button class="button" type="button" data-action="retry-account-closure" data-kind="${deleting ? "delete" : "deactivate"}" ${state.accountLifecycleBusy ? "disabled" : ""}>${state.accountLifecycleBusy ? "Checking…" : "Retry subscription cancellation"}</button>`
        : !deleting ? `<button class="button" type="button" data-action="reactivate-account" ${state.accountLifecycleBusy ? "disabled" : ""}>${state.accountLifecycleBusy ? "Reactivating…" : "Yes, reactivate my account"}</button>` : ""}
      <button class="button secondary" type="button" data-action="signout" ${state.accountLifecycleBusy ? "disabled" : ""}>${pending || deleting ? "Sign out" : "No, sign out"}</button>
    </div>
  </section></div>`;
}

function renderAccountClosed() {
  const notice = state.accountLifecycleNotice || {};
  if (!notice.status) {
    return `<div class="auth-wrap"><section class="auth-card account-lifecycle-card"><h1>Account status</h1><p>Sign in to check your account. Deactivated accounts require your confirmation before they can be used again.</p><a class="button" href="#/signin">Sign in</a></section></div>`;
  }
  const deleting = getRoute().route === "account-deleted" || notice.status === "pending_deletion";
  const date = Number.isFinite(Date.parse(notice.deleteAfter)) ? formatDate(notice.deleteAfter) : "";
  return `<div class="auth-wrap"><section class="auth-card account-lifecycle-card">
    <h1>${deleting ? "Account deletion requested" : "Your account is deactivated"}</h1>
    <p>Your access has stopped. All subscriptions have been cancelled and future subscription billing has stopped.</p>
    <p>${deleting
      ? `Your account will be permanently removed ${date ? `on ${escapeHtml(date)}` : "60 days after your request"}, or earlier by the admin. You will need to register again after removal to return. Private payment and accounting records are retained separately.`
      : "Your details and one-time purchases stay saved. Sign in again if you want to reactivate. Reactivation will not restart subscriptions or billing."}</p>
    <div class="account-lifecycle-actions"><a class="button" href="${deleting ? "#/home" : "#/signin"}">${deleting ? "Go home" : "Sign in to reactivate"}</a></div>
  </section></div>`;
}

async function submitAccountClosure(kind) {
  if (state.user?.role !== "customer" || state.accountLifecycleBusy ||
      !["deactivate", "delete"].includes(kind)) return;
  const status = customerAccountStatus();
  if (status !== "active" && status !== (kind === "delete" ? "deletion_pending_billing" : "deactivating")) return;
  const userId = state.user.id;
  state.accountLifecycleBusy = true;
  state.accountLifecycleError = "";
  const buttons = [...modalRoot.querySelectorAll("button")];
  for (const button of buttons) button.disabled = true;
  try {
    const result = await api(`/api/account/${kind}`, {
      method: "POST", body: JSON.stringify({ confirmation: kind === "delete" ? "DELETE" : "DEACTIVATE" }),
    });
    if (state.user?.id !== userId) return;
    const accountStatus = result.accountStatus || result.user?.accountStatus ||
      (kind === "delete" ? "pending_deletion" : "deactivated");
    clearCustomerAccess();
    state.user = result.user || null;
    closeModal();
    if (state.user && (result.billingCancellationPending || inactiveCustomer())) {
      state.accountLifecycleError = result.billingCancellationPending
        ? result.message || "Subscription cancellation is still being confirmed." : "";
      go("reactivate-account");
    } else {
      state.accountLifecycleNotice = { status: accountStatus, deleteAfter: result.deleteAfter };
      go(kind === "delete" ? "account-deleted" : "account-deactivated");
    }
    showToast(result.message || "Your account request has been saved.");
  } catch (error) {
    if (state.user?.id !== userId) return;
    state.accountLifecycleError = error.message;
    const feedback = modalRoot.querySelector("#account-closure-error");
    if (feedback) { feedback.textContent = error.message; feedback.hidden = false; }
    else showToast(error.message);
    if (error.status === 401) {
      state.user = null;
      clearCustomerAccess();
      closeModal();
      go("signin");
    }
  } finally {
    state.accountLifecycleBusy = false;
    for (const button of buttons) button.disabled = false;
    if (getRoute().route === "reactivate-account") render({ preserveScroll: true });
  }
}

async function reactivateAccount() {
  if (state.user?.role !== "customer" || customerAccountStatus() !== "deactivated" ||
      state.user.billingCancellationPending || state.accountLifecycleBusy) return;
  const userId = state.user.id;
  state.accountLifecycleBusy = true;
  state.accountLifecycleError = "";
  render({ preserveScroll: true });
  try {
    const result = await api("/api/account/reactivate", { method: "POST", body: JSON.stringify({ confirmation: true }) });
    if (state.user?.id !== userId) return;
    state.user = result.user;
    clearCustomerAccess();
    state.accountLifecycleNotice = null;
    go("library");
    showToast("Your account is active again. Subscriptions and billing remain cancelled.");
  } catch (error) {
    if (state.user?.id === userId) state.accountLifecycleError = error.message;
  } finally {
    state.accountLifecycleBusy = false;
    render({ preserveScroll: true });
  }
}

function renderProfileForm() {
  const user = state.user;
  return `<section class="form-card account-profile">
    <div class="section-heading"><div><h2>Profile</h2><p>Your personal details are private and are not shown to website visitors.</p></div></div>
    ${user.role === "customer" ? `<section id="customer-profile-photo" class="customer-profile-photo" aria-label="Profile photo">${renderCustomerPhotoForm(user)}</section>` : ""}
    <form id="profile-form">
      <div class="form-grid">
        <div class="field full"><label for="profile-name">Name</label><input class="input" id="profile-name" name="name" maxlength="100" autocomplete="name" value="${escapeHtml(user.name)}" required /></div>
        <div class="field full"><label for="profile-email">Email</label><input class="input" id="profile-email" type="email" autocomplete="email" value="${escapeHtml(user.email)}" readonly /><small>This is your sign-in email. Email changes are not available here.</small></div>
        <div class="field"><label for="profile-dob">Date of birth</label><input class="input" id="profile-dob" name="dateOfBirth" type="date" min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}" autocomplete="bday" value="${escapeHtml(user.dateOfBirth || "")}" /></div>
        <div class="field"><label for="profile-mobile">Mobile number</label><input class="input" id="profile-mobile" name="mobileNumber" type="tel" maxlength="30" autocomplete="tel" placeholder="+60" value="${escapeHtml(user.mobileNumber || "")}" /></div>
        <div class="field full"><label for="profile-address">${user.role === "customer" ? "Billing address" : "Address"}</label><textarea class="textarea" id="profile-address" name="address" maxlength="500" autocomplete="street-address" rows="3">${escapeHtml(user.address || "")}</textarea>${user.role === "customer" ? "<small>Saved to your library profile. Stripe payment details are managed separately.</small>" : ""}</div>
      </div>
      <p id="profile-error" class="password-message password-error" role="alert" hidden></p>
      <p id="profile-success" class="password-message password-success" role="status" hidden></p>
      <div class="hero-actions"><button class="button" type="submit">Save profile</button>${user.hasPassword !== false ? '<a class="button secondary" href="#/change-password">Change password</a>' : ""}</div>
    </form>
    ${renderAccountControls()}
  </section>`;
}

function renderProfile() {
  if (inactiveCustomer()) return renderAccountLifecycle();
  if (!state.user) {
    return `<div class="page-shell"><section class="section"><div class="empty-state"><h1>Sign in to view your profile</h1><a class="button" href="#/signin">Sign in</a></div></section></div>`;
  }
  return `<div class="page-shell"><header class="page-header"><h1>Your profile</h1><p>Manage your personal and contact details.</p></header><section class="section profile-page"><a class="profile-back-link" href="${state.user.role === "admin" ? "#/admin" : state.user.role === "tutor" ? "#/tutor-dashboard" : "#/library"}">Back to ${state.user.role === "admin" ? "Admin Dashboard" : state.user.role === "tutor" ? "tutor dashboard" : "My Library"}</a>${renderProfileForm()}</section></div>`;
}

function renderSuccess() {
  const confirmed = subscriptionIsCurrent();
  if (!confirmed && state.user?.role === "customer") {
    setTimeout(async () => {
      try {
        const result = await api("/api/account/subscription");
        state.subscription = result.subscription;
        if (getRoute().route === "success") render();
      } catch {
        // The page already explains that confirmation may still be pending.
      }
    }, 900);
  }
  return `
    <div class="page-shell">
      <section class="section">
        <div class="success-panel">
          <div class="success-icon">✓</div>
          <h1 style="margin-right:auto;margin-left:auto;font-size:3.5rem">${confirmed ? "Your library is open." : "Confirming your subscription."}</h1>
          <p style="margin-right:auto;margin-left:auto">${confirmed ? `The plan is active for ${escapeHtml(state.user?.email || "your account")}.` : "Access opens after the server receives Stripe's verified payment confirmation, not from this page. This may take a few moments."}</p>
          <div class="hero-actions" style="justify-content:center">
            <a class="button" href="#/library">Open My Library</a>
            <a class="button secondary" href="#/materials">Keep browsing</a>
          </div>
        </div>
      </section>
    </div>
  `;
}

function renderChangePassword() {
  if (!state.user) {
    return `
      <div class="auth-wrap">
        <section class="auth-card">
          <h1>Change password</h1>
          <p>Sign in to your account before changing your password.</p>
          <div class="hero-actions"><a class="button" href="#/signin">Customer sign in</a><a class="button secondary" href="#/admin">Owner sign in</a></div>
        </section>
      </div>
    `;
  }
  if (state.user.hasPassword === false) {
    return `<div class="auth-wrap"><section class="auth-card"><h1>You sign in with Google</h1><p>This account has no website password. Manage your Google password in your Google account.</p><a class="button secondary" href="#/profile">Back to Profile</a></section></div>`;
  }
  return `
    <div class="auth-wrap">
      <section class="auth-card">
        <h1>Change password</h1>
        <p>Choose a new password for your account. Other devices will be signed out; you will stay signed in here.</p>
        <form id="change-password-form">
          <div class="field">
            <label for="password-account">Account</label>
            <input class="input" id="password-account" type="email" value="${escapeHtml(state.user.email)}" autocomplete="username" readonly />
          </div>
          <div class="field">
            <label for="password-current">Current password</label>
            <input class="input" id="password-current" name="currentPassword" type="password" autocomplete="current-password" maxlength="1024" required />
          </div>
          <div class="field">
            <label for="password-new">New password</label>
            <input class="input" id="password-new" name="newPassword" type="password" autocomplete="new-password" minlength="15" maxlength="128" aria-describedby="password-help" required />
            <small id="password-help">Use 15–128 characters. A phrase with several words is easy to remember.</small>
          </div>
          <div class="field">
            <label for="password-confirm">Confirm new password</label>
            <input class="input" id="password-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="15" maxlength="128" required />
          </div>
          <p id="password-error" class="password-message password-error" role="alert" hidden></p>
          <p id="password-success" class="password-message password-success" role="status" hidden></p>
          <button class="button" type="submit">Save new password</button>
        </form>
        <p><a href="${state.user.role === "admin" ? "#/admin" : state.user.role === "tutor" ? "#/profile" : "#/library"}">Back to ${state.user.role === "admin" ? "Admin Dashboard" : state.user.role === "tutor" ? "Profile" : "My Library"}</a></p>
      </section>
    </div>
  `;
}

function renderAdmin() {
  if (!state.user) {
    return `
      <div class="auth-wrap">
        <section class="auth-card admin-auth-card">
          <span class="staging-badge">Protected staging area</span>
          <h1>Admin sign-in</h1>
          <p>Use the staging administrator account to manage live staging data.</p>
          <form id="admin-auth-form">
            <div class="field">
              <label for="admin-email">Administrator email</label>
              <input class="input" id="admin-email" name="email" type="email" autocomplete="username" required />
            </div>
            <div class="field">
              <label for="admin-password">Password</label>
              <input class="input" id="admin-password" name="password" type="password" autocomplete="current-password" required />
            </div>
            <button class="button" type="submit">Open Admin Dashboard</button>
            <a class="password-recovery-link" href="#/forgot-password">Forgot password?</a>
          </form>
          <p class="auth-note">After signing in, select your name → Change password before sharing the site.</p>
        </section>
      </div>
    `;
  }
  if (state.user.role !== "admin") {
    return `
      <div class="page-shell">
        <section class="section">
          <div class="empty-state">
            <h1 style="margin-right:auto;margin-left:auto;font-size:3rem">Administrator access required</h1>
            <p>Sign out of the customer account, then use the administrator credentials.</p>
            <button class="button" type="button" data-action="signout">Sign out</button>
          </div>
        </section>
      </div>
    `;
  }
  if (!state.adminData) {
    setTimeout(() => loadAdminData(), 0);
    return `
      <div class="page-shell">
        <section class="section"><div class="loading-panel">Loading staging records…</div></section>
      </div>
    `;
  }
  // Keep older in-memory navigation targets working after the dashboard cleanup.
  if (["homepage", "maintenance"].includes(state.adminSection)) {
    state.adminWebsitePage = state.adminSection;
    state.adminSection = "pages";
  }
  const section = state.adminSection;
  return `
    <div class="page-shell">
      <header class="page-header">
        <div class="admin-heading">
          <div>
            <span class="staging-badge">Functional staging</span>
            <h1>Admin Dashboard</h1>
            <p>Edit your website under Website Pages. Manage materials, accounts and sales in the other sections.</p>
          </div>
          <button class="button secondary small" type="button" data-action="refresh-admin">Refresh data</button>
        </div>
      </header>
      <section class="section" style="padding-top:24px">
        <div class="admin-layout">
          <nav class="admin-nav" aria-label="Dashboard sections">
            ${["overview", "profile", "pages", "applications", "tutors", "plans", "materials", "customers", "enquiries", "commissions"].map((item) => `<button class="${section === item ? "active" : ""}" data-action="admin-section" data-section="${item}">${item === "commissions" ? "Commission Reports" : item === "pages" ? "Website Pages" : item === "plans" ? "Plans &amp; Pricing" : item === "applications" ? "Tutor applications" : capitalize(item)}</button>`).join("")}
          </nav>
          <div>${renderAdminSection(section)}</div>
        </div>
      </section>
    </div>
  `;
}

function commissionToday() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

function commissionMoney(sen) {
  return `RM${(sen / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function resetCommissionReport() {
  commissionRequestVersion++;
  state.commissionReport = null;
  state.commissionReportQuery = "";
  state.commissionLoading = false;
  state.commissionError = "";
  state.commissionFilters = null;
}

function captureCommissionFilters(form) {
  commissionRequestVersion++;
  state.commissionFilters = {
    mode: "month", month: commissionToday().slice(0, 7), start: "", end: "", teacherCode: "", subject: "", packageId: "",
    ...state.commissionFilters, ...Object.fromEntries(new FormData(form).entries()),
  };
  state.commissionReport = null;
  state.commissionReportQuery = "";
  state.commissionLoading = false;
  state.commissionError = "";
  const results = document.querySelector("#commission-report-results");
  if (results) results.innerHTML = renderCommissionResults();
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = false;
}

function renderCommissionResults() {
  if (state.commissionLoading) return '<p role="status">Generating commission report…</p>';
  if (state.commissionError) return `<p role="alert" class="commission-error">${escapeHtml(state.commissionError)}</p>`;
  const report = state.commissionReport;
  if (!report) return '<p class="admin-content-note">Choose the dates and filters, then generate your report.</p>';
  return `<div class="commission-report-heading">
    <p>${escapeHtml(report.filters.start)} to ${escapeHtml(report.filters.end)} · MYR</p>
    <a class="button secondary small" href="/api/admin/commissions/export?${escapeHtml(state.commissionReportQuery)}">Export CSV (Excel)</a>
    </div>
    ${report.teachers.length ? `<div class="table-wrap"><table class="data-table commission-report-table">
      <caption class="sr-only">Commission report grouped by teacher and package</caption>
      <thead><tr><th>Teacher code</th><th>Teacher</th><th>Subject</th><th>Package</th><th class="commission-number">Units sold</th><th class="commission-number">Sales amount</th><th class="commission-number">Commission</th></tr></thead>
      <tbody>${report.teachers.map((teacher) => teacher.rows.map((row) => `<tr>
        <td>${escapeHtml(row.teacherCode)}</td><td>${escapeHtml(row.teacherName)}</td>
        <td>${escapeHtml(row.subjects.join(", "))}</td><td>${escapeHtml(row.packageName)}</td>
        <td class="commission-number">${row.units.toLocaleString()}</td>
        <td class="commission-number">${commissionMoney(row.salesAmount)}</td>
        <td class="commission-number">${commissionMoney(row.commission)}<small>${row.rates.map((rate) => rate / 100).join(", ")}%</small></td>
        </tr>`).join("") + `<tr class="commission-subtotal"><td>${escapeHtml(teacher.teacherCode)}</td><th scope="row" colspan="3">${escapeHtml(teacher.teacherName)} total</th>
        <td class="commission-number">${teacher.units.toLocaleString()}</td><td class="commission-number">${commissionMoney(teacher.salesAmount)}</td><td class="commission-number">${commissionMoney(teacher.commission)}</td></tr>`).join("")}
      </tbody><tfoot><tr><th scope="row" colspan="6">Total commission earned</th><td class="commission-number">${commissionMoney(report.totalCommission)}</td></tr></tfoot>
    </table></div>` : '<p class="commission-empty">No recorded sales match these dates and filters. Check the range, or add a sale under Sales recorded.</p>'}
    <p class="admin-content-note">Preparation fees are separate. Shared package sales appear under each assigned teacher; do not add teacher sales subtotals to calculate overall business revenue.</p>`;
}

function renderCommissions() {
  const data = state.adminData.commissions || { teachers: [], packages: [], recentSales: [], subjects: [], historicalPackages: [] };
  const filters = state.commissionFilters || { mode: "month", month: commissionToday().slice(0, 7), start: "", end: "", teacherCode: "", subject: "", packageId: "" };
  const tab = state.commissionTab;
  const option = (value, label, selected) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
  let content;
  if (tab === "reports") {
    const packages = [...new Map([...data.historicalPackages, ...data.packages].map((pack) => [pack.id, pack])).values()];
    content = `<form id="commission-report-form" class="commission-filter-form"><div class="form-grid">
      <div class="field"><label for="commission-period">Report period</label><select class="select" id="commission-period" name="mode">${option("month", "Month", filters.mode)}${option("custom", "Custom date range", filters.mode)}</select></div>
      <div class="field" ${filters.mode === "month" ? "" : "hidden"}><label for="commission-month">Month</label><input class="input" id="commission-month" name="month" type="month" value="${escapeHtml(filters.month)}" ${filters.mode === "month" ? "required" : "disabled"} /></div>
      <div class="field" ${filters.mode === "custom" ? "" : "hidden"}><label for="commission-start">Start date</label><input class="input" id="commission-start" name="start" type="date" value="${escapeHtml(filters.start)}" ${filters.mode === "custom" ? "required" : "disabled"} /></div>
      <div class="field" ${filters.mode === "custom" ? "" : "hidden"}><label for="commission-end">End date</label><input class="input" id="commission-end" name="end" type="date" value="${escapeHtml(filters.end)}" ${filters.mode === "custom" ? "required" : "disabled"} /></div>
      <div class="field"><label for="commission-teacher">Teacher code</label><select class="select" id="commission-teacher" name="teacherCode"><option value="">All teachers</option>${data.teachers.map((teacher) => option(teacher.code, `${teacher.code} — ${teacher.name}`, filters.teacherCode)).join("")}</select></div>
      <div class="field"><label for="commission-subject">Subject</label><select class="select" id="commission-subject" name="subject"><option value="">All subjects</option>${data.subjects.map((subject) => option(subject, subject, filters.subject)).join("")}</select></div>
      <div class="field"><label for="commission-package">Package</label><select class="select" id="commission-package" name="packageId"><option value="">All packages</option>${packages.map((pack) => option(pack.id, pack.name, filters.packageId)).join("")}</select></div>
      <div class="field full"><button class="button" type="submit" ${state.commissionLoading ? "disabled" : ""}>Generate Commission Report</button></div>
      </div></form><div id="commission-report-results" aria-live="polite">${renderCommissionResults()}</div>`;
  } else if (tab === "packages") {
    content = `<div class="commission-toolbar"><p>These packages are for internal accounting only. They do not change the customer shop or subscription plans.</p><button class="button small" data-action="add-commission-package">Add package</button></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Package</th><th>Price per unit</th><th>Teachers and rates</th><th>Status</th><th></th></tr></thead><tbody>
      ${data.packages.map((pack) => `<tr><td>${escapeHtml(pack.name)}<br /><small>${escapeHtml(pack.subject)}</small></td><td>${commissionMoney(pack.unitPrice)}</td><td>${pack.contributors.map((entry) => {
        const teacher = data.teachers.find((item) => item.tutorId === entry.tutorId);
        return `${escapeHtml(teacher?.code || "")} — ${escapeHtml(teacher?.name || "Former contributor")} (${entry.rateBps / 100}%)`;
      }).join("<br />")}</td><td>${pack.active ? "Active" : "Inactive"}</td><td><button class="button secondary small" data-action="edit-commission-package" data-package="${escapeHtml(pack.id)}" aria-label="Edit ${escapeHtml(pack.name)}">Edit</button></td></tr>`).join("")}
      </tbody></table></div>${data.packages.length ? "" : '<p class="commission-empty">Add a package, choose its subject and price, then assign its teachers and commission rates.</p>'}`;
  } else if (tab === "teachers") {
    content = `<p>Teacher codes are generated automatically and stay private. Add contributors under Tutors, then set their agreed preparation fee here. No payment is made by this feature.</p>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Teacher code</th><th>Teacher</th><th>Preparation fee</th><th></th></tr></thead><tbody>
      ${data.teachers.filter((teacher) => teacher.available).map((teacher) => `<tr><td>${escapeHtml(teacher.code)}</td><td>${escapeHtml(teacher.name)}</td><td>${commissionMoney(teacher.preparationFee)}</td><td><button class="button secondary small" data-action="edit-preparation-fee" data-tutor="${escapeHtml(teacher.tutorId)}" aria-label="Edit preparation fee for ${escapeHtml(teacher.name)}">Edit fee</button></td></tr>`).join("")}
      </tbody></table></div>${data.teachers.some((teacher) => teacher.available) ? "" : '<p class="commission-empty">No approved contributors yet. Add a teacher or examiner under Tutors first.</p>'}`;
  } else {
    content = `<div class="commission-toolbar"><p>Record a completed package sale here. Commission is calculated automatically from the saved package price and teacher rates. This is not connected to Stripe.</p><button class="button small" data-action="record-commission-sale" ${data.packages.some((pack) => pack.active) ? "" : "disabled"}>Record sale</button></div>
      ${data.packages.some((pack) => pack.active) ? "" : '<p class="commission-empty">Add an active package before recording a sale.</p>'}
      <p class="admin-content-note">Latest 50 entries. Reports include all entries. To correct an entry, void it with a reason, then record a replacement.</p>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Date / reference</th><th>Package</th><th>Units</th><th>Sales amount</th><th>Commission</th><th>Status</th><th></th></tr></thead><tbody>
      ${data.recentSales.map((sale) => `<tr><td>${escapeHtml(sale.date)}<br /><small>${escapeHtml(sale.reference)}</small></td><td>${escapeHtml(sale.packageName)}<br /><small>${escapeHtml(sale.subject)}</small></td><td>${sale.units}</td><td>${commissionMoney(sale.salesAmount)}</td><td>${commissionMoney(sale.credits.reduce((sum, entry) => sum + entry.commission, 0))}</td><td>${sale.voidedAt ? `Voided<br /><small>${escapeHtml(sale.voidReason)}</small>` : "Recorded"}</td><td>${sale.voidedAt ? "" : `<button class="button secondary small" data-action="void-commission-sale" data-sale="${escapeHtml(sale.id)}">Void entry</button>`}</td></tr>`).join("")}
      </tbody></table></div>${data.recentSales.length ? "" : '<p class="commission-empty">No sales recorded yet.</p>'}`;
  }
  return `<section class="dashboard-card commission-dashboard">
    <div class="section-heading"><div><h2>Commission Reports</h2><p>Private teacher earnings, based on the sales you record. No money is moved or reserved.</p></div></div>
    <nav class="commission-tabs" aria-label="Commission sections">${[["reports", "Reports"], ["teachers", "Teachers & fees"], ["packages", "Packages & rates"], ["sales", "Sales recorded"]].map(([id, label]) =>
      `<button type="button" class="button secondary small ${tab === id ? "selected" : ""}" aria-pressed="${tab === id}" data-action="commission-tab" data-tab="${id}">${label}</button>`).join("")}</nav>
    ${content}</section>`;
}

function openCommissionPackageEditor(id) {
  const data = state.adminData.commissions;
  const pack = data.packages.find((item) => item.id === id);
  const teachers = data.teachers.filter((teacher) => teacher.available || pack?.contributors.some((entry) => entry.tutorId === teacher.tutorId));
  if (!teachers.length) { showToast("Add an approved teacher under Tutors first."); return; }
  openModal(`<div class="modal-header"><h2>${pack ? "Edit" : "Add"} commission package</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <form id="commission-package-form" data-package="${escapeHtml(pack?.id || "")}"><div class="form-grid">
      <div class="field full"><label for="accounting-package-name">Package name</label><input class="input" id="accounting-package-name" name="name" maxlength="140" value="${escapeHtml(pack?.name || "")}" required /></div>
      <div class="field"><label for="accounting-package-subject">Subject</label><input class="input" id="accounting-package-subject" name="subject" maxlength="80" value="${escapeHtml(pack?.subject || "")}" required /></div>
      <div class="field"><label for="accounting-package-price">Price per unit (RM)</label><input class="input" id="accounting-package-price" name="unitPrice" type="number" min="0" max="9999999.99" step="0.01" value="${pack ? (pack.unitPrice / 100).toFixed(2) : ""}" required /></div>
      <fieldset class="field full commission-contributors"><legend>Assigned teachers</legend>
      ${teachers.map((teacher) => {
        const entry = pack?.contributors.find((item) => item.tutorId === teacher.tutorId);
        return `<div class="commission-contributor"><label class="check-field"><input type="checkbox" name="teacherIds" value="${escapeHtml(teacher.tutorId)}" ${entry ? "checked" : ""} /> ${escapeHtml(teacher.code)} — ${escapeHtml(teacher.name)}${teacher.available ? "" : " (not available)"}</label>
          <label for="rate-${escapeHtml(teacher.tutorId)}">Commission (%)</label><input class="input" id="rate-${escapeHtml(teacher.tutorId)}" name="rate-${escapeHtml(teacher.tutorId)}" type="number" min="0" max="100" step="0.01" value="${entry ? entry.rateBps / 100 : 10}" ${entry ? "required" : "disabled"} /></div>`;
      }).join("")}</fieldset>
      <p class="admin-content-note field full">Choose at least one teacher. Each receives their own percentage of the full package sale amount. Combined rates cannot exceed 100%. Changes apply to new entries; recorded sales keep their original prices and rates.</p>
      <label class="check-field field full"><input type="checkbox" name="active" ${!pack || pack.active ? "checked" : ""} /> Active — allow new sales entries</label>
      <div class="field full"><button class="button" type="submit">Save package</button></div>
    </div></form>`);
}

function openCommissionSaleForm() {
  const packages = state.adminData.commissions.packages.filter((pack) => pack.active);
  openModal(`<div class="modal-header"><h2>Record package sale</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <p>This records earnings only. It does not charge a customer, update a subscription or connect to Stripe.</p>
    <form id="commission-sale-form"><div class="form-grid">
      <div class="field full"><label for="accounting-sale-package">Package</label><select class="select" id="accounting-sale-package" name="packageId" required><option value="">Choose a package</option>${packages.map((pack) => `<option value="${escapeHtml(pack.id)}">${escapeHtml(pack.name)} — ${commissionMoney(pack.unitPrice)} per unit</option>`).join("")}</select></div>
      <div class="field"><label for="accounting-sale-date">Sale date (Malaysia)</label><input class="input" id="accounting-sale-date" name="date" type="date" min="1900-01-01" max="${commissionToday()}" value="${commissionToday()}" required /></div>
      <div class="field"><label for="accounting-sale-units">Units sold</label><input class="input" id="accounting-sale-units" name="units" type="number" min="1" max="100000" step="1" value="1" required /></div>
      <div class="field full"><label for="accounting-sale-reference">Sale reference</label><input class="input" id="accounting-sale-reference" name="reference" maxlength="120" required /><small>Use a unique receipt or batch reference to avoid recording the same sale twice.</small></div>
      <div class="field full"><label for="accounting-sale-notes">Notes (optional)</label><textarea class="textarea" id="accounting-sale-notes" name="notes" maxlength="500"></textarea></div>
      <p class="admin-content-note field full">Sales amount = saved price per unit × units sold. Teacher commissions are calculated when you save.</p>
      <div class="field full"><button class="button" type="submit">Record sale</button></div>
    </div></form>`);
}

async function generateCommissionReport(form) {
  const ownerId = state.user?.id;
  const version = ++commissionRequestVersion;
  const values = Object.fromEntries(new FormData(form).entries());
  state.commissionFilters = { ...state.commissionFilters, ...values };
  const query = new URLSearchParams(values.mode === "custom" ? { start: values.start, end: values.end } : { month: values.month });
  for (const key of ["teacherCode", "subject", "packageId"]) if (values[key]) query.set(key, values[key]);
  state.commissionLoading = true;
  state.commissionReport = null;
  state.commissionReportQuery = "";
  state.commissionError = "";
  document.querySelector("#commission-report-results").innerHTML = renderCommissionResults();
  try {
    const report = await api(`/api/admin/commissions/report?${query}`);
    if (version !== commissionRequestVersion || state.user?.id !== ownerId || state.user?.role !== "admin") return;
    state.commissionReport = report;
    state.commissionReportQuery = query.toString();
  } catch (error) {
    if (version === commissionRequestVersion && state.user?.id === ownerId) state.commissionError = error.message;
  } finally {
    if (version === commissionRequestVersion && state.user?.id === ownerId && state.user?.role === "admin") {
      state.commissionLoading = false;
      if (getRoute().route === "admin" && state.adminSection === "commissions") render({ preserveScroll: true });
    }
  }
}

const websitePageLabels = {
  homepage: "Homepage", about: "About", contact: "Contact and FAQs",
  policies: "Policies and terms", tuition: "Online Tuition", maintenance: "Maintenance",
};

function renderWebsitePages() {
  const page = Object.hasOwn(websitePageLabels, state.adminWebsitePage) ? state.adminWebsitePage : "homepage";
  const content = ["about", "contact", "policies"].includes(page) ? renderWebsitePageEditor(page)
    : page === "tuition" ? renderTuitionPageEditor() : renderAdminSection(page);
  return `<div class="website-pages">
    <div class="section-heading"><div><h2>Website Pages</h2><p>Choose a page to edit its content. Save your changes on each page.</p></div></div>
    <div class="website-page-tabs" role="tablist" aria-label="Website pages">${Object.entries(websitePageLabels).map(([key, label]) =>
      `<button type="button" role="tab" id="website-tab-${key}" aria-selected="${page === key}" aria-controls="website-page-panel" tabindex="${page === key ? 0 : -1}" data-action="website-page" data-page="${key}">${label}</button>`).join("")}</div>
    <div role="tabpanel" id="website-page-panel" aria-labelledby="website-tab-${page}">${content}</div>
  </div>`;
}

function renderWebsitePageEditor(page) {
  const saved = state.adminData.websitePages?.[page] || websitePages[page];
  if (!saved) return '<div class="dashboard-card"><p>Refresh data to load this page.</p></div>';
  const content = state.websitePageDrafts[page] || saved;
  const faq = page === "contact";
  const field = (name, label, max, textarea = false, type = "text", optional = false) =>
    `<div class="field full"><label for="website-${name}">${label}${optional ? " (optional)" : ""}</label>${textarea
      ? `<textarea class="textarea" id="website-${name}" name="${name}" maxlength="${max}" rows="3" ${optional ? "" : "required"}>${escapeHtml(content[name] || "")}</textarea>`
      : `<input class="input" id="website-${name}" name="${name}" type="${type}" maxlength="${max}" value="${escapeHtml(content[name] || "")}" ${optional ? "" : "required"}>`}</div>`;
  return `<div class="dashboard-card website-page-editor">
    <div class="section-heading"><div><h3>${websitePageLabels[page]}</h3><p>Edit the text customers see on this page. Line breaks are supported.</p></div><a class="button secondary small" href="#/${page}" target="_blank" rel="noopener">View saved page</a></div>
    <form id="admin-website-page-form" data-page="${page}">
      <div class="form-grid">${field("title", "Page heading", 140)}${field("intro", "Page introduction", 1000, true)}
        ${faq ? `${field("email", "Contact email", 254, false, "email")}${field("phone", "Contact phone number", 30, false, "tel", true)}${field("hours", "Opening hours", 300, true)}` : ""}
      </div>
      <div class="website-section-heading"><h4>${faq ? "Frequently asked questions" : "Page sections"}</h4><button class="button secondary small" type="button" data-action="add-page-block" ${content.sections.length >= 20 ? "disabled" : ""}>${faq ? "Add question" : "Add section"}</button></div>
      <div class="website-page-blocks">${content.sections.map((section, index) =>
        `<fieldset data-page-block="${index}"><legend>${faq ? "Question" : "Section"} ${index + 1}</legend>
          <div class="field"><label for="website-section-${index}-heading">${faq ? "Question" : "Section heading"}</label><input class="input" id="website-section-${index}-heading" name="section-${index}-heading" maxlength="200" value="${escapeHtml(section.heading)}" required></div>
          <div class="field"><label for="website-section-${index}-body">${faq ? "Answer" : "Section text"}</label><textarea class="textarea" id="website-section-${index}-body" name="section-${index}-body" maxlength="10000" rows="5" required>${escapeHtml(section.body)}</textarea></div>
          <button class="button secondary small" type="button" data-action="remove-page-block" data-index="${index}" aria-label="Remove ${faq ? "question" : "section"} ${index + 1}">${faq ? "Remove question" : "Remove section"}</button>
        </fieldset>`).join("") || `<p class="admin-content-note">No ${faq ? "questions" : "sections"} added. Use the button above to add one.</p>`}</div>
      <p class="admin-content-note">Adding or removing sections changes this draft only. Select Save page to publish your changes.</p>
      <p id="website-page-error" role="alert" hidden></p>
      <div class="admin-form-actions"><button class="button" type="submit">Save page</button><button class="button secondary" type="button" data-action="discard-page-draft" ${state.websitePageDrafts[page] ? "" : "disabled"}>Discard changes</button><span class="website-page-save-state" role="status">${state.websitePageDrafts[page] ? "Unsaved changes" : "Showing saved content"}</span></div>
    </form>
  </div>`;
}

function captureWebsitePageForm(form) {
  const page = form.dataset.page;
  const field = (name) => form.elements.namedItem(name)?.value || "";
  const result = { title: field("title"), intro: field("intro"),
    sections: Array.from(form.querySelectorAll("[data-page-block]"), (block) => ({
      heading: field(`section-${block.dataset.pageBlock}-heading`),
      body: field(`section-${block.dataset.pageBlock}-body`),
    })) };
  if (page === "contact") Object.assign(result, { email: field("email"), phone: field("phone"), hours: field("hours") });
  state.websitePageDrafts[page] = result;
  return result;
}

function renderTuitionPageEditor() {
  const tutors = state.adminData.tutors.filter((tutor) => !tutor.applicationId || tutor.applicationStatus === "approved");
  return `<div class="dashboard-card">
    <div class="section-heading"><div><h3>Online Tuition</h3><p>Edit the public tutor profiles and the About the Tutor text formatting.</p></div><a class="button secondary small" href="#/tuition" target="_blank" rel="noopener">View saved page</a></div>
    <div class="tuition-format-entry"><div><h4>About the Tutor text</h4><p>Set the heading, text sizes, alignment and lists on tuition pages.</p></div><button class="button secondary small" data-action="format-tuition-text">Format text</button></div>
    <div class="admin-subject-list">${tutors.map((tutor) => `<article class="admin-subject-row">
      <div class="admin-subject-info"><div class="admin-tutor-avatar"><span aria-hidden="true">${escapeHtml(tutor.initials)}</span></div><div><h4>${escapeHtml(tutor.name)}</h4><p>${escapeHtml(tutor.subjects.join(", ") || "No subjects selected")}</p><span class="status">${tutor.tuitionPublished ? "Shown on tuition pages" : "Hidden from tuition pages"}</span></div></div>
      <button class="button secondary small" data-action="edit-tuition-profile" data-tutor="${escapeHtml(tutor.id)}" aria-label="Edit public profile for ${escapeHtml(tutor.name)}">Edit profile</button>
    </article>`).join("") || '<p>No approved tutors yet. Add a tutor or approve an application under Tutor applications.</p>'}</div>
    <p class="admin-content-note">Use Tutors to add tutor records and manage private details or login accounts.</p><button class="button secondary small" data-action="admin-section" data-section="tutors">Manage tutor records</button>
  </div>`;
}

function rememberMaintenanceForm(form) {
  const field = (name) => form.elements.namedItem(name);
  state.maintenanceDraft = {
    ...state.adminData.maintenance,
    enabled: field("enabled").checked, timerEnabled: field("timerEnabled").checked,
    endAction: field("endAction").value,
    restartTimer: field("restartTimer").checked,
    duration: Object.fromEntries(["months", "days", "hours", "minutes"].map((key) => [key, field(key).value])),
    content: Object.fromEntries(["status", "headline", "description", "retryLabel", "thanks", "bookTitle", "bookCaption", "footerText"].map((key) => [key, field(key).value])),
  };
  state.maintenanceDirty = true;
}

const signupEmailFields = {
  subject: ["Welcome and verification email subject", 160],
  resendSubject: ["Resent email subject", 160],
  greeting: ["Greeting", 200],
  message: ["Welcome message and instructions", 3000],
  buttonLabel: ["Verification button text", 60],
  footer: ["Footer message", 1500],
  supportEmail: ["Support email address", 254],
  googleSubject: ["Google welcome email subject", 160],
  googleMessage: ["Google welcome message", 3000],
  googleButtonLabel: ["Google welcome button text", 60],
};

function captureEmailTemplateForm(form) {
  const draft = Object.fromEntries(Object.keys(signupEmailFields)
    .map((key) => [key, form.elements.namedItem(key)?.value || ""]));
  state.emailTemplateDraft = draft;
  return draft;
}

function renderEmailTemplateEditor() {
  const saved = state.adminData?.emailTemplate;
  if (!saved) return '<section class="dashboard-card email-template-editor"><h3>Email Template</h3><p>Refresh dashboard data to load the welcome email template.</p></section>';
  const template = state.emailTemplateDraft || saved;
  const delivery = state.adminData.emailDelivery || {};
  const mode = state.emailTemplateMode === "google-welcome" ? "google-welcome" : "verification";
  const field = (key) => {
    const [label, max] = signupEmailFields[key];
    const multiline = ["message", "footer", "googleMessage"].includes(key);
    return `<div class="field full"><label for="email-template-${key}">${label}</label>${multiline
      ? `<textarea class="textarea" id="email-template-${key}" name="${key}" rows="${key === "footer" ? 4 : 5}" maxlength="${max}" ${state.emailTemplateBusy ? "disabled" : ""} required>${escapeHtml(template[key] || "")}</textarea>`
      : `<input class="input" id="email-template-${key}" type="${key === "supportEmail" ? "email" : "text"}" name="${key}" maxlength="${max}" value="${escapeHtml(template[key] || "")}" ${state.emailTemplateBusy ? "disabled" : ""} required>`}</div>`;
  };
  return `<section class="dashboard-card email-template-editor" aria-labelledby="email-template-heading">
    <header><h3 id="email-template-heading">Email Template</h3><p>Edit the welcome and verification emails sent to new customers.</p></header>
    <p class="email-template-sender">From: <strong>${escapeHtml(delivery.senderName || "IGCSE Library")}</strong>${delivery.sender ? ` &lt;${escapeHtml(delivery.sender)}&gt;` : " — add your sender address in the private email settings"}</p>
    <p class="admin-content-note">Use <code>{name}</code> in the greeting, either welcome message or footer for the customer's name. Verification emails include the link, 24-hour expiry and resend instructions automatically. New verified Google accounts receive a welcome email without another verification step.</p>
    <form id="admin-email-template-form">
      <div class="form-grid">
        <div class="field full"><h4>Welcome and verification</h4><p>For customers who need to verify their email address.</p></div>
        ${["subject", "resendSubject", "message", "buttonLabel"].map(field).join("")}
        <div class="field full"><h4>Google welcome</h4><p>Sent once when a customer creates an account with an email already verified by Google.</p></div>
        ${["googleSubject", "googleMessage", "googleButtonLabel"].map(field).join("")}
        <div class="field full"><h4>Shared details</h4><p>These details appear in both emails.</p></div>
        ${["greeting", "footer", "supportEmail"].map(field).join("")}
        <div class="field full"><label for="email-template-preview-mode">Email to preview or test</label>
          <select class="input" id="email-template-preview-mode" name="previewMode" ${state.emailTemplateBusy ? "disabled" : ""}>
            <option value="verification" ${mode === "verification" ? "selected" : ""}>Welcome and verification</option>
            <option value="google-welcome" ${mode === "google-welcome" ? "selected" : ""}>Google welcome</option>
          </select>
        </div>
      </div>
      <p class="email-template-save-state" role="status">${state.emailTemplateBusy ? "Please wait…" : state.emailTemplateDraft ? "Unsaved changes" : "Saved template"}</p>
      <p class="email-template-feedback" role="status" ${state.emailTemplateFeedback ? "" : "hidden"}>${escapeHtml(state.emailTemplateFeedback)}</p>
      <p class="password-error email-template-error" role="alert" ${state.emailTemplateError ? "" : "hidden"}>${escapeHtml(state.emailTemplateError)}</p>
      <div class="email-template-actions">
        <button class="button" type="submit" ${state.emailTemplateBusy ? "disabled" : ""}>Save email template</button>
        <button class="button secondary" type="button" data-action="preview-email-template" ${state.emailTemplateBusy ? "disabled" : ""}>Preview email</button>
        <button class="button secondary" type="button" data-action="test-email-template" ${state.emailTemplateBusy || !delivery.ready ? "disabled" : ""}>Send test email</button>
        <button class="button ghost" type="button" data-action="restore-email-template" ${state.emailTemplateBusy ? "disabled" : ""}>Restore default</button>
      </div>
      <p class="admin-content-note">Preview and test use the text currently in this editor. A test email goes only to your signed-in admin address${state.user?.email ? ` (${escapeHtml(state.user.email)})` : ""} and has no working verification link. Save to apply changes to future emails. Restoring the default also needs saving.</p>
      ${!delivery.ready ? '<p class="admin-content-note">Test sending is unavailable until the sender email settings and public website address are configured.</p>' : ""}
    </form>
  </section>`;
}

async function editEmailTemplate(action, form) {
  if (state.user?.role !== "admin" || !state.adminData || state.emailTemplateBusy || !form) return;
  if (action !== "restore" && form.reportValidity?.() === false) return;
  const ownerId = state.user.id;
  const template = captureEmailTemplateForm(form);
  const signature = JSON.stringify(template);
  const mode = (form.elements.namedItem("previewMode")?.value || state.emailTemplateMode) === "google-welcome"
    ? "google-welcome" : "verification";
  state.emailTemplateMode = mode;
  const testSignature = JSON.stringify({ template, mode });
  state.emailTemplateBusy = true;
  state.emailTemplateFeedback = "";
  state.emailTemplateError = "";
  render({ preserveScroll: true });
  const sameAdmin = () => state.user?.id === ownerId && state.user.role === "admin";
  try {
    if (action === "restore") {
      const result = await api("/api/admin/email-template");
      if (!sameAdmin()) return;
      state.emailTemplateDefaults = result.defaults;
      state.emailTemplateDraft = { ...result.defaults };
      state.emailTemplateTest = null;
      state.emailTemplateFeedback = "Default restored in the editor. Select Save email template to apply it.";
    } else if (action === "preview") {
      const result = await api(`/api/admin/email-template/preview${mode === "google-welcome" ? "?mode=google-welcome" : ""}`, { method: "POST", body: signature });
      if (!sameAdmin()) return;
      const previewTitle = mode === "google-welcome" ? "Google welcome email preview" : "Welcome and verification email preview";
      openModal(`<div class="modal-header"><h2>${previewTitle}</h2><button class="icon-button" data-action="close-modal" aria-label="Close email preview">×</button></div>
        <p><strong>Subject:</strong> ${escapeHtml(result.subject)}</p><p class="admin-content-note">Sample customer details. Previewing does not send an email or save the template.</p>
        <iframe class="email-template-preview" title="${previewTitle}" sandbox="" referrerpolicy="no-referrer" srcdoc="${escapeHtml(result.html)}"></iframe>
        <details class="email-template-plain"><summary>Plain-text version</summary><pre>${escapeHtml(result.text)}</pre></details>`);
    } else if (action === "test") {
      if (!state.emailTemplateTest || state.emailTemplateTest.signature !== testSignature ||
          state.emailTemplateTest.status === "sent") {
        state.emailTemplateTest = { requestId: crypto.randomUUID(), signature: testSignature, status: "sending" };
      }
      const attempt = state.emailTemplateTest;
      const result = await api("/api/admin/email-template/test", {
        method: "POST", body: JSON.stringify({ template, requestId: attempt.requestId,
          ...(mode === "google-welcome" ? { mode } : {}) }),
      });
      if (!sameAdmin()) return;
      attempt.status = result.status;
      state.emailTemplateFeedback = result.message || `Test email status: ${result.status}.`;
    } else if (action === "save") {
      const result = await api("/api/admin/email-template", { method: "PUT", body: signature });
      if (!sameAdmin()) return;
      state.adminData.emailTemplate = result.template;
      state.emailTemplateDraft = null;
      state.emailTemplateFeedback = "Email template saved. Future emails will use this version.";
    }
  } catch (error) {
    if (!sameAdmin()) return;
    state.emailTemplateError = error.message;
    // Keep a test's request ID after an uncertain result to avoid sending twice.
    if (action === "test" && state.emailTemplateTest) state.emailTemplateTest.status = "unconfirmed";
  } finally {
    state.emailTemplateBusy = false;
    if (sameAdmin()) render({ preserveScroll: true });
  }
}

function selectMaintenanceTab(tab, { focus = false } = {}) {
  if (state.user?.role !== "admin" || !state.adminData || state.adminSection !== "pages" ||
      state.adminWebsitePage !== "maintenance" || getRoute().route !== "admin" ||
      !["page", "email"].includes(tab)) return;
  state.adminMaintenanceTab = tab;
  // Preserve both forms and their drafts while the admin moves between tabs.
  for (const id of ["page", "email"]) {
    const button = document.querySelector(`#admin-maintenance-tab-${id}`);
    const panel = document.querySelector(`#admin-maintenance-panel-${id}`);
    button?.setAttribute("aria-selected", String(id === tab));
    button?.setAttribute("tabindex", id === tab ? "0" : "-1");
    if (panel) panel.hidden = id !== tab;
    if (id === tab && focus) button?.focus();
  }
}

function renderMaintenanceSettings() {
  const settings = state.maintenanceDraft || state.adminData.maintenance;
  const selected = state.adminMaintenanceTab === "email" ? "email" : "page";
  const fields = {
    status: ["Status line", 100], headline: ["Page heading", 120],
    description: ["Main message", 1000], retryLabel: ["Retry button text", 40],
    thanks: ["Thank-you message", 200], bookTitle: ["Text on the book", 80],
    bookCaption: ["Book caption", 100], footerText: ["Footer message", 200],
  };
  const ending = settings.endsAt ? new Date(settings.endsAt).toLocaleString("en-MY", {
    dateStyle: "medium", timeStyle: "short",
  }) : "";
  return `<div class="maintenance-workspace">
    <div class="admin-pricing-tabs maintenance-editor-tabs" role="tablist" aria-label="Maintenance settings">
      ${[["page", "Maintenance Page"], ["email", "Email Templates"]].map(([id, label]) =>
        `<button class="admin-pricing-tab" type="button" role="tab" id="admin-maintenance-tab-${id}"
          data-action="admin-maintenance-tab" data-tab="${id}" aria-controls="admin-maintenance-panel-${id}"
          aria-selected="${selected === id}" tabindex="${selected === id ? 0 : -1}">${label}</button>`).join("")}
    </div>
    <section class="maintenance-editor-panel" id="admin-maintenance-panel-page" role="tabpanel"
      aria-labelledby="admin-maintenance-tab-page" tabindex="0" ${selected === "page" ? "" : "hidden"}>
    <div class="dashboard-card maintenance-settings">
    <div class="section-heading"><div><h2>Maintenance</h2><p>Pause the public website while you make updates. Admin access stays available.</p></div><span class="status ${settings.enabled ? "draft" : "active"}" id="maintenance-live-status">${settings.enabled ? "Maintenance is on" : "Website is open"}</span></div>
    <form id="admin-maintenance-form">
      <div class="maintenance-controls">
        <label class="maintenance-switch" for="maintenance-enabled"><input type="checkbox" role="switch" id="maintenance-enabled" name="enabled" ${settings.enabled ? "checked" : ""}><span><strong>Maintenance mode</strong><small>Visitors and customers see the maintenance page when this is on.</small></span></label>
        <label class="maintenance-switch" for="maintenance-timer"><input type="checkbox" role="switch" id="maintenance-timer" name="timerEnabled" ${settings.timerEnabled ? "checked" : ""}><span><strong>Enable timer</strong><small>The timer starts when you save with maintenance mode on.</small></span></label>
        <fieldset id="maintenance-timer-fields" ${settings.timerEnabled ? "" : "disabled"}><legend>Timer duration</legend>
          <div class="maintenance-duration">${Object.entries({ months: 120, days: 365, hours: 23, minutes: 59 }).map(([key, max]) =>
            `<div class="field"><label for="maintenance-${key}">${capitalize(key)}</label><input class="input" type="number" id="maintenance-${key}" name="${key}" min="0" max="${max}" step="1" required value="${settings.duration[key]}"></div>`).join("")}</div>
          <div class="field"><label for="maintenance-end-action">When the timer ends</label><select class="select" id="maintenance-end-action" name="endAction"><option value="automatic" ${settings.endAction === "automatic" ? "selected" : ""}>Automatic — reopen the website</option><option value="manual" ${settings.endAction === "manual" ? "selected" : ""}>Manual — keep maintenance on until I turn it off</option></select></div>
          <p class="admin-content-note">Months follow the calendar. Changing the duration while maintenance is on starts a new timer when saved. Editing only the page text keeps the current timer.</p>
          ${ending ? `<p class="admin-content-note">Saved timer ends: ${escapeHtml(ending)}. ${settings.endAction === "automatic" ? "The website reopens automatically." : "The website stays in maintenance until you turn it off."}</p>` : ""}
          <label class="checkbox-row"><input type="checkbox" name="restartTimer" ${settings.restartTimer ? "checked" : ""}>Restart the timer from now when I save</label>
        </fieldset>
      </div>
      <h3>Maintenance page text</h3><p class="admin-content-note">Edit the text below and save, then preview the saved page. Line breaks are supported in the heading, main message and book text.</p>
      <div class="form-grid">${Object.entries(fields).map(([key, [label, max]]) =>
        `<div class="field full"><label for="maintenance-${key}">${label}</label>${["headline", "description", "bookTitle"].includes(key)
          ? `<textarea class="textarea" id="maintenance-${key}" name="${key}" maxlength="${max}" rows="${key === "description" ? 4 : 2}" required>${escapeHtml(settings.content[key])}</textarea>`
          : `<input class="input" id="maintenance-${key}" name="${key}" maxlength="${max}" value="${escapeHtml(settings.content[key])}" required>`}</div>`).join("")}
        <div class="field full"><p id="maintenance-save-error" role="alert" hidden></p><div class="maintenance-form-actions"><button class="button" type="submit">Save maintenance settings</button><a class="button secondary" href="/api/admin/maintenance/preview" target="_blank" rel="noopener">Preview saved page</a></div><p class="admin-content-note">Changes take effect only after saving. You can turn maintenance off at any time. Admin sign-in is always available at <a href="/admin#/admin">/admin#/admin</a>.</p></div>
      </div>
    </form>
    </div></section>
    <section class="maintenance-editor-panel" id="admin-maintenance-panel-email" role="tabpanel"
      aria-labelledby="admin-maintenance-tab-email" tabindex="0" ${selected === "email" ? "" : "hidden"}>
      ${renderEmailTemplateEditor()}
    </section>
  </div>`;
}

async function checkMaintenance() {
  try {
    const result = await api("/api/maintenance");
    const before = state.maintenance;
    state.maintenance = result.maintenance;
    if (result.maintenance.enabled && !result.bypass) {
      if (!["admin", "verify-email", "forgot-password", "reset-password"].includes(getRoute().route)) { location.reload(); return; }
      if (state.user?.role === "admin") {
        state.user = null;
        state.adminData = null;
        closeModal();
        render();
      }
      return;
    }
    if (state.adminData) state.adminData.maintenance = result.maintenance;
    const changed = before.enabled !== result.maintenance.enabled || before.endsAt !== result.maintenance.endsAt ||
      before.endAction !== result.maintenance.endAction;
    const badge = document.querySelector("#maintenance-live-status");
    if (badge) badge.textContent = result.maintenance.enabled ? "Maintenance is on" : "Website is open";
    if (changed && !state.maintenanceDirty && getRoute().route === "admin" &&
        state.adminSection === "pages" && state.adminWebsitePage === "maintenance") {
      render({ preserveScroll: true });
    }
  } catch { /* A failed poll must never change the saved maintenance setting. */ }
}

function renderAdminSection(section) {
  const data = state.adminData;
  if (section === "pages") return renderWebsitePages();
  if (section === "maintenance") return renderMaintenanceSettings();
  if (section === "commissions") return renderCommissions();
  if (section === "profile") return renderProfileForm();
  if (section === "applications") {
    const applications = data.tutors.filter((tutor) => tutor.applicationId);
    return `<div class="dashboard-card">
      <div class="section-heading"><div><h2>Tutor applications</h2><p>Review applications before approving a tutor and creating a login.</p></div><a class="button secondary small" href="#/be-a-tutor">View form</a></div>
      ${!data.applicationEmailConfigured ? '<p class="application-email-notice">Email sending is not connected yet. Applications are saved here; notification and confirmation emails stay queued until the email settings are added.</p>' : ""}
      <div class="admin-subject-list">${applications.slice().reverse().map((tutor) => {
        const emails = data.applicationEmails?.[tutor.applicationId];
        return `<article class="admin-subject-row">
          <div class="admin-subject-info"><div class="admin-tutor-avatar"><span aria-hidden="true">${escapeHtml(tutor.initials)}</span></div><div><h3>${escapeHtml(tutor.name)}</h3><p>${escapeHtml(tutor.email)}</p><span class="status ${tutor.applicationStatus === "approved" ? "active" : "draft"}">${capitalize(tutor.applicationStatus)}</span><p>${formatDate(tutor.appliedAt)} · Confirmation email: ${emails?.applicant.status === "sent" ? "sent to provider" : "pending"}</p></div></div>
          <div class="admin-subject-actions"><button class="button secondary small" data-action="review-application" data-tutor="${escapeHtml(tutor.id)}">View application</button></div>
        </article>`;
      }).join("") || '<div class="empty-state"><p>No applications yet. New “Be a tutor” submissions will appear here.</p></div>'}</div>
      <p class="admin-content-note">Approval does not publish a profile, send an approval email or create a login. After approval, go to Tutors and select Create tutor login if needed.</p>
    </div>`;
  }
  if (section === "tutors") {
    return `
      <div class="dashboard-card">
        <div class="section-heading"><div><h2>Tutor management</h2><p>Manage tutor records, private contact details and upload logins. Contact details and CVs stay private.</p></div><button class="button small" data-action="add-tutor">Add tutor</button></div>
        <p class="admin-content-note">Public profiles and About the Tutor formatting are under Website Pages → Online Tuition.</p>
        <div class="admin-subject-list">
          ${data.tutors.filter((tutor) => !tutor.applicationId || tutor.applicationStatus === "approved").map((tutor) => `
            <article class="admin-subject-row">
              <div class="admin-subject-info">
                <div class="admin-tutor-avatar"><span aria-hidden="true">${escapeHtml(tutor.initials)}</span></div>
                <div><h3>${escapeHtml(tutor.name)}</h3><p>${escapeHtml(tutor.role)}</p>${tutor.subjects?.length ? `<span class="status">${escapeHtml(tutor.subjects.join(", "))}</span>` : ""}<p class="admin-content-note">${tutor.tuitionPublished ? "Shown on tuition pages" : "Hidden from tuition pages"}</p></div>
              </div>
              <div class="admin-subject-actions">
                <button class="button secondary small" data-action="edit-tutor" data-tutor="${escapeHtml(tutor.id)}" aria-label="Edit ${escapeHtml(tutor.name)}">Edit</button>
                ${tutor.loginAccount ? `<span class="admin-content-note">${tutor.loginAccount.role === "admin" ? "Uses owner login" : `Tutor login: ${escapeHtml(tutor.loginAccount.email)}`}</span>` : `<button class="button secondary small" data-action="create-tutor-login" data-tutor="${escapeHtml(tutor.id)}">Create tutor login</button>`}
              </div>
            </article>
          `).join("") || '<div class="empty-state"><p>No tutors have been added. Add a tutor to create their teaching profile.</p></div>'}
        </div>
        <p class="admin-content-note">Saving tutor details does not create a login. Select Create tutor login to give upload access. Tutors cannot access customer, payment or owner settings. The owner continues to use the existing owner account.</p>
      </div>
    `;
  }
  if (section === "homepage") {
    const content = state.homepageDraft || data.homepage;
    return `
      <div class="dashboard-card">
        <div class="section-heading"><div><h2>Homepage text</h2><p>Saved changes appear on this staging website.</p></div></div>
        <form id="admin-homepage-form">
          <div class="form-grid">
            <div class="field full"><label for="homepage-headline">Main headline</label><input class="input" id="homepage-headline" name="headline" maxlength="140" value="${escapeHtml(content.headline)}" required /></div>
            <div class="field full"><label for="homepage-intro">Main introduction</label><textarea class="textarea" id="homepage-intro" name="intro" maxlength="500" required>${escapeHtml(content.intro)}</textarea></div>
            <div class="field full"><label for="homepage-book-cover">Book cover text</label><textarea class="textarea" id="homepage-book-cover" name="bookCoverText" rows="2" maxlength="40" aria-describedby="homepage-book-cover-help" required>${escapeHtml(content.bookCoverText || "IGCSE\nLIBRARY")}</textarea><small id="homepage-book-cover-help">Text on the purple book on the homepage. Keep it short; use Enter for a second line. Maximum 40 characters.</small></div>
            <div class="field full"><label for="homepage-subjects-heading">Subject section heading</label><input class="input" id="homepage-subjects-heading" name="subjectsHeading" maxlength="100" value="${escapeHtml(content.subjectsHeading)}" required /></div>
            <div class="field full"><label for="homepage-subjects-intro">Subject section introduction</label><textarea class="textarea" id="homepage-subjects-intro" name="subjectsIntro" maxlength="300" required>${escapeHtml(content.subjectsIntro)}</textarea></div>
            <div class="field full admin-form-actions"><button class="button" type="submit">Save homepage</button><a class="button secondary" href="#/home">View homepage</a></div>
          </div>
        </form>
      </div>
      <div class="dashboard-card">
        <div class="section-heading"><div><h2>Subject cards</h2><p>Set availability, show or hide cards, and change their order.</p></div><button class="button small" data-action="add-subject">Add subject</button></div>
        <div class="admin-subject-list">
          ${data.subjects.map((subject, index) => `
            <article class="admin-subject-row">
              <div class="admin-subject-info">
                <span class="admin-subject-symbol" aria-hidden="true">${escapeHtml(subject.symbol)}</span>
                <div><h3>${escapeHtml(subject.name)}</h3><p>${escapeHtml(subject.description)}</p><div class="tag-row"><span class="status ${subject.published ? "active" : "draft"}">${subject.published ? "Shown on homepage" : "Hidden"}</span><span class="status">${subject.status === "coming-soon" ? "Coming soon" : "Available now"}</span></div></div>
              </div>
              <div class="admin-subject-actions">
                <button class="button secondary small" data-action="edit-subject" data-subject="${escapeHtml(subject.id)}" aria-label="Edit ${escapeHtml(subject.name)}">Edit</button>
                <button class="button secondary small" data-action="toggle-subject" data-subject="${escapeHtml(subject.id)}" aria-label="${subject.published ? "Hide" : "Show"} ${escapeHtml(subject.name)}">${subject.published ? "Hide" : "Show"}</button>
                <button class="button secondary small reorder-button" data-action="move-subject" data-subject="${escapeHtml(subject.id)}" data-direction="-1" aria-label="Move ${escapeHtml(subject.name)} up" ${index === 0 ? "disabled" : ""}>↑</button>
                <button class="button secondary small reorder-button" data-action="move-subject" data-subject="${escapeHtml(subject.id)}" data-direction="1" aria-label="Move ${escapeHtml(subject.name)} down" ${index === data.subjects.length - 1 ? "disabled" : ""}>↓</button>
              </div>
            </article>
          `).join("") || '<div class="empty-state"><p>Add a subject to start building the homepage list.</p></div>'}
        </div>
        <p class="admin-content-note">Coming-soon cards announce a subject without linking to materials. Hiding a card does not unpublish its materials. Hide every card to remove the subject section.</p>
      </div>
    `;
  }
  if (section === "plans") return renderAdminPricing(data);
  if (section === "materials") {
    return renderOwnerMaterials(data);
  }
  if (section === "customers") {
    return renderAdminCustomers(data);
  }
  if (section === "enquiries") {
    return `
      <div class="dashboard-card">
        <div class="section-heading"><div><h2>Tuition enquiries</h2><p>New requests submitted through the website appear here.</p></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Contact</th><th>Student</th><th>Subject</th><th>Tutor</th><th>Preference</th><th>Status</th><th>Submission</th></tr></thead><tbody>
          ${data.enquiries.map((enquiry) => `<tr>
            <td><strong>${escapeHtml(enquiry.name)}</strong><br /><small>${escapeHtml(enquiry.email)}</small></td>
            <td>${escapeHtml(enquiry.year)}</td>
            <td>${escapeHtml(enquiry.subject)}</td>
            <td>${escapeHtml(enquiry.tutorName || "General enquiry")}</td>
            <td>${escapeHtml(enquiry.time || "Not provided")}</td>
            <td>
              <select class="select compact-select" data-enquiry-status="${escapeHtml(enquiry.id)}" aria-label="Status for ${escapeHtml(enquiry.name)}">
                ${["new", "contacted", "matched", "closed"].map((status) => `<option value="${status}" ${enquiry.status === status ? "selected" : ""}>${capitalize(status)}</option>`).join("")}
              </select>
            </td>
            <td><button class="button secondary small" type="button" data-action="view-enquiry" data-enquiry="${escapeHtml(enquiry.id)}" aria-haspopup="dialog">View submission</button></td>
          </tr>`).join("")}
        </tbody></table></div>
      </div>
    `;
  }
  return `
    <div class="stat-grid">
      <div class="stat-card"><strong>${data.metrics.activeSubscriptions}</strong><span>Active subscriptions</span></div>
      <div class="stat-card"><strong>RM${Number(data.metrics.monthlyRecurringRevenue).toLocaleString()}</strong><span>Monthly recurring revenue</span></div>
      <div class="stat-card"><strong>${data.metrics.publishedMaterials}</strong><span>Published materials</span></div>
      <div class="stat-card"><strong>${data.metrics.openEnquiries}</strong><span>Open tuition enquiries</span></div>
    </div>
    <div class="dashboard-card">
      <h2 style="font-size:2rem">Recent activity</h2>
      <div class="library-list">
        ${data.activity.length ? data.activity.map((item) => `<div class="library-item"><span class="file-icon">${activityIcon(item.type)}</span><div><strong>${escapeHtml(item.message)}</strong><p>${escapeHtml(item.detail || "Staging update")}</p></div><span>${formatDate(item.createdAt)}</span></div>`).join("") : '<div class="empty-state"><p>No activity has been recorded yet.</p></div>'}
      </div>
    </div>
  `;
}

function customerDeletionDays(deleteAfter) {
  const end = Date.parse(deleteAfter);
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / 86400000)) : null;
}

function renderAdminCustomers(data) {
  const customers = data.customers || [];
  const active = customers.filter((customer) => customerAccountStatus(customer) === "active");
  const deactivated = customers.filter((customer) => ["deactivated", "deactivating"].includes(customerAccountStatus(customer)));
  const past = customers.filter((customer) => ["pending_deletion", "deletion_pending_billing"].includes(customerAccountStatus(customer)));
  const identity = (customer) => `<strong>${escapeHtml(customer.name)}</strong><br><small>${escapeHtml(customer.email)}</small>`;
  return `<div class="admin-customer-sections">
    <section class="dashboard-card" aria-labelledby="active-customers-heading">
      <div class="section-heading"><div><h2 id="active-customers-heading">Customers and access</h2><p>Review active accounts and manage subscription access.</p></div></div>
      ${active.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Access until</th><th></th></tr></thead><tbody>
        ${active.map((customer) => {
          const subscription = customer.subscription;
          const plan = data.plans.find((item) => item.id === subscription?.planId);
          return `<tr><td>${identity(customer)}</td><td>${plan ? escapeHtml(plan.name) : "No plan"}</td>
            <td><span class="status ${subscription?.status === "active" ? "active" : "draft"}">${subscription ? capitalize(subscription.status.replace("_", " ")) : "Inactive"}</span></td>
            <td>${subscription ? formatDate(subscription.currentPeriodEnd) : "—"}</td>
            <td><button class="button secondary small" type="button" data-action="edit-access" data-customer="${escapeHtml(customer.id)}">Manage</button></td></tr>`;
        }).join("")}
      </tbody></table></div>` : '<p class="admin-content-note">No active customers.</p>'}
    </section>
    <section class="dashboard-card" aria-labelledby="deactivated-customers-heading">
      <div class="section-heading"><div><h2 id="deactivated-customers-heading">Deactivated Users</h2><p>These customers must sign in and confirm reactivation. Subscriptions do not restart when an account is reactivated.</p></div></div>
      ${deactivated.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Customer</th><th>Deactivated</th><th>Subscriptions</th></tr></thead><tbody>
        ${deactivated.map((customer) => `<tr><td>${identity(customer)}</td><td>${customer.deactivatedAt ? formatDate(customer.deactivatedAt) : "Processing"}</td>
          <td>${customer.billingCancellationPending || customerAccountStatus(customer) === "deactivating" ? '<span class="status draft">Cancellation pending</span>' : '<span class="status">Cancelled — no future subscription billing</span>'}</td></tr>`).join("")}
      </tbody></table></div>` : '<p class="admin-content-note">No deactivated users.</p>'}
    </section>
    <section class="dashboard-card" aria-labelledby="past-customers-heading">
      <div class="section-heading"><div><h2 id="past-customers-heading">Past Customers</h2><p>Deletion is automatic 60 days after the request. You can permanently remove an account earlier once subscription cancellation is confirmed.</p></div></div>
      ${past.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Customer</th><th>Requested</th><th>Automatic deletion</th><th>Status</th><th></th></tr></thead><tbody>
        ${past.map((customer) => {
          const pending = customer.billingCancellationPending || customerAccountStatus(customer) === "deletion_pending_billing";
          const days = customerDeletionDays(customer.deleteAfter);
          return `<tr><td>${identity(customer)}</td><td>${customer.deletionRequestedAt ? formatDate(customer.deletionRequestedAt) : "—"}</td>
            <td>${customer.deleteAfter ? formatDate(customer.deleteAfter) : "Pending"}${days !== null ? `<br><small>${days ? `${days} day${days === 1 ? "" : "s"} remaining` : "Due for deletion"}</small>` : ""}</td>
            <td><span class="status draft">${pending ? "Cancellation pending" : "Awaiting deletion"}</span></td>
            <td><button class="button secondary small account-delete-button" type="button" data-action="request-permanent-customer-delete" data-customer="${escapeHtml(customer.id)}" ${pending ? "disabled" : ""}>Delete permanently</button></td></tr>`;
        }).join("")}
      </tbody></table></div>` : '<p class="admin-content-note">No past customers awaiting deletion.</p>'}
    </section>
  </div>`;
}

function openPermanentCustomerDeletion(customerId) {
  if (state.user?.role !== "admin") return;
  const customer = state.adminData?.customers.find((item) => item.id === customerId);
  if (!customer || customerAccountStatus(customer) !== "pending_deletion" || customer.billingCancellationPending) return;
  openModal(`<div class="modal-header"><h2 id="permanent-customer-delete-heading">Permanently delete this account?</h2><button class="icon-button" type="button" data-action="close-modal" aria-label="Close deletion confirmation">×</button></div>
    <p><strong>${escapeHtml(customer.name)}</strong><br>${escapeHtml(customer.email)}</p>
    <p>This removes the account now instead of waiting for the 60-day deadline. The customer must register again to return. This cannot be undone. Private payment and accounting records are retained separately.</p>
    <p id="permanent-customer-delete-error" class="password-error" role="alert" hidden></p>
    <div class="account-lifecycle-actions"><button class="button secondary" type="button" data-action="close-modal">Keep until scheduled deletion</button><button class="button account-delete-button" type="button" data-action="confirm-permanent-customer-delete" data-customer="${escapeHtml(customer.id)}">Delete permanently</button></div>`,
  { labelledBy: "permanent-customer-delete-heading" });
}

async function permanentlyDeleteCustomer(customerId) {
  if (state.user?.role !== "admin" || state.accountLifecycleBusy) return;
  const customer = state.adminData?.customers.find((item) => item.id === customerId);
  if (!customer || customerAccountStatus(customer) !== "pending_deletion" || customer.billingCancellationPending) return;
  const adminId = state.user.id;
  state.accountLifecycleBusy = true;
  const buttons = [...modalRoot.querySelectorAll("button")];
  for (const button of buttons) button.disabled = true;
  try {
    await api(`/api/admin/customers/${encodeURIComponent(customerId)}`, { method: "DELETE" });
    if (state.user?.id !== adminId || state.user?.role !== "admin") return;
    closeModal();
    await loadAdminData(true);
    showToast("Customer account permanently deleted.");
  } catch (error) {
    if (state.user?.id !== adminId || state.user?.role !== "admin") return;
    const feedback = modalRoot.querySelector("#permanent-customer-delete-error");
    if (feedback) { feedback.textContent = error.message; feedback.hidden = false; }
    else showToast(error.message);
  } finally {
    state.accountLifecycleBusy = false;
    for (const button of buttons) button.disabled = false;
  }
}

function renderOwnerMaterials(data) {
  const tabs = [["learning", "Learning materials"], ["subjects", "Subjects customers see"]];
  const selected = state.adminMaterialsTab === "subjects" ? "subjects" : "learning";
  return `
    <div class="owner-material-tabs" role="tablist" aria-label="Materials sections">
      ${tabs.map(([id, label]) => `<button class="button secondary owner-material-tab" type="button" role="tab"
        id="owner-material-tab-${id}" aria-controls="owner-material-panel-${id}"
        aria-selected="${selected === id}" tabindex="${selected === id ? "0" : "-1"}"
        data-action="admin-material-tab" data-tab="${id}">${label}</button>`).join("")}
    </div>
    ${tabs.map(([id]) => `<section class="owner-material-panel" id="owner-material-panel-${id}" role="tabpanel"
      aria-labelledby="owner-material-tab-${id}" tabindex="0" ${selected === id ? "" : "hidden"}>
      ${selected !== id ? "" : id === "subjects"
        ? renderMaterialSubjectSettings(data, { stage: "", year: "", subject: "" })
        : renderOwnerMaterialFilters(data) + materialList(data, { ownerFiltered: true })}
    </section>`).join("")}`;
}

function renderAdminPricing(data) {
  const selected = state.adminPricingTab === "individual" ? "individual" : "subscription";
  const tabs = [["subscription", "Subscription"], ["individual", "Individual Pricing"]];
  return `<div class="admin-pricing">
    <header class="admin-pricing-heading"><h2>Plans &amp; Pricing</h2><p>Manage subscriptions and one-time material prices.</p></header>
    <div class="admin-pricing-tabs" role="tablist" aria-label="Plans and pricing">
      ${tabs.map(([id, label]) => `<button class="admin-pricing-tab" type="button" role="tab"
        id="admin-pricing-tab-${id}" data-action="admin-pricing-tab" data-tab="${id}"
        aria-controls="admin-pricing-panel-${id}" aria-selected="${selected === id}"
        tabindex="${selected === id ? 0 : -1}">${label}</button>`).join("")}
    </div>
    <section class="admin-pricing-panel" id="admin-pricing-panel-subscription" role="tabpanel"
      aria-labelledby="admin-pricing-tab-subscription" tabindex="0" ${selected === "subscription" ? "" : "hidden"}>
      <div class="admin-pricing-settings">
        <section class="dashboard-card admin-pricing-card" aria-labelledby="subscription-sales-heading">
          <header><h3 id="subscription-sales-heading">Subscription sales</h3><p>Choose when customers can buy a subscription.</p></header>
          <form id="admin-subscription-sales-form" class="subscription-sales-form">
            <label class="subscription-sales-option" for="subscription-sales-enabled"><input id="subscription-sales-enabled" type="checkbox" name="enabled" role="switch" ${data.subscriptionsEnabled === true ? "checked" : ""} /><span>Enable subscriptions</span></label>
            <p class="admin-pricing-saved-mode" role="status">Saved mode: ${data.subscriptionsEnabled === true ? "Individual purchases and subscriptions" : "Individual purchases only"}</p>
            <p class="admin-content-note">When off, customers see one-time purchases. You can still prepare subscription prices here.</p>
            <p class="admin-content-note">Existing paid access, renewals, invoices and purchases stay unchanged. Earlier Stripe checkout links may still complete; this switch does not cancel them.</p>
            <button class="button" type="submit">Save sales options</button>
          </form>
        </section>
        <section class="dashboard-card admin-pricing-card" aria-labelledby="annual-pricing-heading">
          <header><h3 id="annual-pricing-heading">Annual pricing</h3><p>Set one annual discount for all subscription plans.</p></header>
          <form id="admin-annual-discount-form" class="admin-pricing-discount-form">
            <div class="field"><label for="annual-discount-percent">Annual discount (%)</label><input class="input annual-discount-input" id="annual-discount-percent" name="percent" type="number" min="0" max="100" step="0.01" value="${Number(data.annualDiscountPercent ?? 10)}" aria-describedby="annual-discount-help" required /><small id="annual-discount-help">0–100%, with up to two decimal places.</small></div>
            <p class="admin-pricing-formula">Yearly price = monthly price × 12, minus the annual discount.</p>
            <p class="admin-content-note">Save to update yearly prices and the savings text. Existing subscriptions keep their agreed prices and renewal amounts.</p>
            <button class="button" type="submit">Save annual discount</button>
          </form>
        </section>
      </div>
      <section class="dashboard-card admin-pricing-card admin-pricing-plans" aria-labelledby="subscription-prices-heading">
        <div class="section-heading"><div><h3 id="subscription-prices-heading">Monthly and annual prices</h3><p>Edit a plan to set its monthly price, included years and visibility. Yearly prices are calculated using the saved annual discount.</p></div><button class="button small" type="button" data-action="add-plan">Create plan</button></div>
        <div class="admin-plan-prices">
          ${(data.plans || []).map((plan) => `<article class="admin-plan-price">
            <header><h4>${escapeHtml(plan.name)}</h4><p>${escapeHtml(plan.years)}</p><span class="status ${plan.published ? "active" : "draft"}">${plan.published ? "Published" : "Draft"}</span></header>
            <dl><div><dt>Monthly price</dt><dd>${invoiceMoney(Math.round(Number(plan.monthly) * 100), "myr")}<span>/ month</span></dd></div><div><dt>Annual price</dt><dd>${invoiceMoney(Math.round(Number(plan.annual) * 100), "myr")}<span>/ year</span></dd></div></dl>
            <button class="button secondary small" type="button" data-action="edit-plan" data-plan="${escapeHtml(plan.id)}" aria-label="Edit ${escapeHtml(plan.name)}">Edit plan</button>
          </article>`).join("") || '<p class="admin-content-note">No subscription plans yet. Select Create plan to add one.</p>'}
        </div>
      </section>
    </section>
    <section class="admin-pricing-panel" id="admin-pricing-panel-individual" role="tabpanel"
      aria-labelledby="admin-pricing-tab-individual" tabindex="0" ${selected === "individual" ? "" : "hidden"}>
      ${renderChapterPriceSettings(data)}
    </section>
  </div>`;
}

function selectAdminPricingTab(tab, { focus = false } = {}) {
  if (state.user?.role !== "admin" || state.adminSection !== "plans" ||
      !state.adminData || !["subscription", "individual"].includes(tab)) return;
  state.adminPricingTab = tab;
  // Keep both panels in place so switching tabs does not discard typed settings.
  for (const id of ["subscription", "individual"]) {
    const button = document.querySelector(`#admin-pricing-tab-${id}`);
    const panel = document.querySelector(`#admin-pricing-panel-${id}`);
    button?.setAttribute("aria-selected", String(id === tab));
    button?.setAttribute("tabindex", id === tab ? "0" : "-1");
    if (panel) panel.hidden = id !== tab;
    if (id === tab && focus) button?.focus();
  }
}

function renderChapterPriceSettings(data) {
  const items = data.resources || [];
  return `<div class="dashboard-card chapter-price-settings">
    <div class="section-heading"><div><h2>Individual chapter prices</h2><p>Use one uploaded PDF for each chapter. Select Edit chapter to change its price, update availability or upload an optional PDF.</p></div></div>
    <p class="admin-content-note">Prices can be changed at any time. New checkouts use the new price; existing checkouts keep their quoted price. Completed purchases and invoices keep the amount paid. Unpublished materials and hidden subjects cannot be bought, but existing purchases remain accessible while their PDF is available.</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Chapter</th><th>Year and subject</th><th>One-time price</th><th>Individual sales</th><th></th></tr></thead><tbody>
      ${items.map((item) => `<tr><td><strong>${escapeHtml(item.title)}</strong><br /><small>${item.storedFile ? "PDF uploaded" : "PDF not uploaded"}</small></td>
        <td>${escapeHtml(item.year)}<br /><small>${escapeHtml(item.subject)}</small></td>
        <td>${item.chapterPrice === undefined ? "Not set" : invoiceMoney(Math.round(item.chapterPrice * 100), "myr")}</td>
        <td>${item.chapterEnabled ? item.storedFile ? "Enabled" : "Waiting for PDF" : "Disabled"}</td>
        <td><div class="material-row-actions"><button class="button secondary small" type="button" data-action="edit-chapter-price" data-resource="${item.id}">Edit chapter</button>${item.storedFile ? `<button class="button secondary small" type="button" data-action="remove-chapter-pdf" data-resource="${item.id}">Remove PDF</button>` : ""}</div></td></tr>`).join("")}
    </tbody></table></div>${items.length ? "" : '<p>Upload chapter PDFs under Materials first.</p>'}
  </div>`;
}

function openChapterPriceEditor(id) {
  if (state.user?.role !== "admin") return;
  const item = state.adminData?.resources.find((resource) => resource.id === Number(id));
  if (!item) return;
  openModal(`<div class="modal-header"><h2>Chapter price and PDF</h2><button class="icon-button" data-action="close-modal" aria-label="Close chapter price editor">×</button></div>
    <p>${escapeHtml(item.title)} — ${escapeHtml(item.year)} ${escapeHtml(item.subject)}</p>
    <form id="admin-chapter-price-form" data-resource="${item.id}">
      <div class="field"><label for="chapter-price">One-time price (RM)</label><input class="input" id="chapter-price" name="price" type="number" min="2" max="999999.99" step="0.01" value="${item.chapterPrice ?? ""}" required /><small>RM2.00 minimum. This is a one-time price, not a monthly fee.</small></div>
      <div class="field"><label for="chapter-file">Chapter PDF <span>(optional)</span></label><input class="input file-input" id="chapter-file" name="file" type="file" accept="application/pdf,.pdf" aria-describedby="chapter-file-help" /><small id="chapter-file-help">${item.storedFile ? `Current PDF: ${escapeHtml(item.fileName || "Uploaded PDF")}. Leave this blank to keep it, or choose a PDF to replace it.` : "PDF not uploaded. You can save all chapter settings without choosing a file."} Maximum 8 MB and 100 pages. Replacing the PDF also updates it for existing buyers.</small></div>
      ${item.storedFile ? `<div class="material-row-actions"><button class="button secondary small" type="button" data-action="remove-chapter-pdf" data-resource="${item.id}">Remove PDF</button></div>` : ""}
      <label class="check-field"><input type="checkbox" name="enabled" ${item.chapterEnabled ? "checked" : ""} /> Allow individual purchase</label>
      <p class="secure-note">You can save with or without a PDF, even when Allow individual purchase is selected. ${item.storedFile ? "Customers can buy this chapter when the material is published and its subject is shown." : "Individual sales will show Waiting for PDF. Customers cannot buy it until a PDF is uploaded."} Saving does not change subscription prices or past purchases.</p>
      <button class="button" type="submit">Save chapter</button>
    </form>`);
}

function changeOwnerMaterialsTab(tab) {
  if (state.user?.role !== "admin" || state.adminSection !== "materials" ||
      getRoute().route !== "admin" || !["subjects", "learning"].includes(tab)) return;
  state.adminMaterialsTab = tab;
  render({ preserveScroll: true });
  document.querySelector(`#owner-material-tab-${tab}`)?.focus();
}

function renderOwnerMaterialFilters(data) {
  const filters = state.adminMaterialFilters;
  const options = (key, label, choices) => `<div class="field"><label for="admin-material-${key}">${label}</label>
    <select class="select" id="admin-material-${key}" data-admin-material-filter="${key}"><option value="">All</option>
    ${choices.map((item) => {
      const value = typeof item === "string" ? item : item.value;
      const text = typeof item === "string" ? item : item.label;
      return `<option value="${escapeHtml(value)}" ${filters[key] === value ? "selected" : ""}>${escapeHtml(text)}</option>`;
    }).join("")}</select></div>`;
  return `<div class="dashboard-card">
    <div class="section-heading"><div><h2>Materials filters</h2><p>Find learning materials by stage, year, subject or topic.</p></div>
      <button class="button secondary small" type="button" data-action="clear-admin-material-filters">Clear filters</button></div>
    <div class="filter-bar owner-material-filters" aria-label="Owner material filters">
      <div class="field"><label for="admin-material-query">Search title or topic</label><input class="input" id="admin-material-query"
        type="search" maxlength="200" value="${escapeHtml(filters.query)}" placeholder="Try algebra or electricity" data-admin-material-filter="query" /></div>
      ${options("stage", "Key stage", ["KS3", "KS4"])}
      ${options("year", "Year group", window.SiteValidation.materialYears(filters.stage))}
      ${options("subject", "Subject", (data.materialSubjects || []).map((subject) => ({
        value: subject.name, label: window.SiteValidation.materialSubjectLabel(subject, filters.stage || window.SiteValidation.materialStageForYear(filters.year)),
      })))}
    </div>
    <p class="admin-content-note">These filters only narrow the learning materials list. Your selections stay when you switch tabs. Manage customer subject visibility in “Subjects customers see”.</p>
  </div>`;
}

function materialSubjectGroupDirty(draft) {
  return JSON.stringify(draft.subjects) !== JSON.stringify(draft.original);
}

function materialSubjectGroupDraft(data, year) {
  let draft = state.materialSubjectDrafts[year];
  if (!draft || draft.ownerId !== state.user?.id || (!draft.saving && !materialSubjectGroupDirty(draft))) {
    const current = (data.materialSubjects || []).filter((subject) =>
      window.SiteValidation.materialSubjectAvailable(subject, "", year));
    const original = current.map((subject) => ({ name: subject.name, code: subject.code || "" }));
    draft = { ownerId: state.user?.id, subjects: original.map((item) => ({ ...item })),
      original, baseIds: current.map((subject) => subject.id), saving: false, error: "" };
    state.materialSubjectDrafts[year] = draft;
  }
  return draft;
}

function renderMaterialSubjectSettings(data, filters = state.adminMaterialFilters) {
  const { stage, year } = filters;
  const years = window.SiteValidation.materialYears(stage).filter((item) => !year || item === year);
  const anySaving = Object.values(state.materialSubjectDrafts).some((draft) => draft.saving);
  return `<div class="dashboard-card">
    <div class="section-heading"><div><h2>Subjects customers see</h2><p>Add or remove subjects for each year, then select Save changes.</p></div></div>
    <div class="material-subject-stages">${years.map((year) => {
      const stage = window.SiteValidation.materialStageForYear(year);
      const draft = materialSubjectGroupDraft(data, year);
      const dirty = materialSubjectGroupDirty(draft), suffix = year.replace(" ", "-");
      return `<section class="material-subject-group" aria-labelledby="materials-subjects-${suffix}">
      <h3 id="materials-subjects-${suffix}">${stage} · ${year}</h3>
      <div class="material-subject-list">${draft.subjects.length ? draft.subjects.map((subject, index) =>
        `<div class="material-subject-setting"><span>${escapeHtml(window.SiteValidation.materialSubjectLabel(subject, stage))}</span>
          <button class="button secondary small" type="button" data-action="remove-material-group-subject"
            data-year="${year}" data-index="${index}" aria-label="Remove ${escapeHtml(subject.name)} from ${stage}, ${year}"
            ${draft.saving ? "disabled" : ""}>Remove</button></div>`).join("")
        : '<p class="admin-content-note">No subjects selected for this year.</p>'}</div>
      <form class="material-subject-add" data-material-subject-add data-year="${year}">
        <div class="field"><label for="material-group-name-${suffix}">Subject name</label>
          <input class="input" id="material-group-name-${suffix}" name="name" list="material-group-options-${suffix}"
            maxlength="80" autocomplete="off" placeholder="Choose or type a subject" required ${draft.saving ? "disabled" : ""} />
          <datalist id="material-group-options-${suffix}">${(data.materialSubjects || [])
            .filter((subject) => !draft.subjects.some((item) => item.name === subject.name))
            .map((subject) => `<option value="${escapeHtml(subject.name)}"></option>`).join("")}</datalist></div>
        <div class="field"><label for="material-group-code-${suffix}">Syllabus code (optional)</label>
          <input class="input" id="material-group-code-${suffix}" name="code" maxlength="4" pattern="[0-9]{4}"
            inputmode="numeric" placeholder="For example, 0625" ${draft.saving ? "disabled" : ""} /></div>
        <button class="button secondary small" type="submit" ${draft.saving ? "disabled" : ""}>Add subject</button>
      </form>
      <p class="admin-content-note material-subject-feedback" role="status">${escapeHtml(draft.error ||
        (draft.saving ? "Saving…" : dirty ? "Unsaved changes. Customers still see the saved subjects." : "Saved subjects."))}</p>
      <div class="material-subject-actions">
        <button class="button small" type="button" data-action="save-material-subject-group" data-year="${year}"
          aria-label="Save changes for ${stage}, ${year}" ${!dirty || anySaving ? "disabled" : ""}>${draft.saving ? "Saving…" : "Save changes"}</button>
        <button class="button secondary small" type="button" data-action="discard-material-subject-group" data-year="${year}"
          ${!dirty || draft.saving ? "disabled" : ""}>Discard changes</button>
      </div>
    </section>`;
    }).join("")}</div>
    <p class="admin-content-note">Removing a subject affects customer browsing for that year only, after saving. Other years, uploaded PDFs, publication status, existing subscription access, homepage cards and tuition profiles stay unchanged. Removed subjects can be added again. With “All” years selected, customers see subjects saved in at least one matching year.</p>
  </div>`;
}

function activityIcon(type) {
  return { homepage: "H", subject: "✦", tutor: "T", payment: "RM", material: "PDF", enquiry: "@", plan: "P", customer: "C", subscription: "S" }[type] || "•";
}

function renderTuitionFormatControls() {
  const field = state.tuitionFormattingField;
  const style = state.tuitionFormattingDraft?.[field] || {};
  const select = (name, label, options, current) => `<div class="field"><label for="tuition-format-${name}">${label}</label><select class="select" id="tuition-format-${name}" name="${name}" data-tuition-format-control>${options.map(([value, text]) => `<option value="${value}" ${value === current ? "selected" : ""}>${text}</option>`).join("")}</select></div>`;
  return `<div class="form-grid">
    ${select("weight", "Weight", [["default", "Default"], ["normal", "Normal"], ["bold", "Bold"]], style.weight || "default")}
    ${select("size", "Text size", [["small", "Small"], ["default", "Default"], ["large", "Large"]], style.size || "default")}
    ${select("align", "Alignment", [["left", "Left"], ["center", "Centre"], ["right", "Right"]], style.align || "left")}
    ${tuitionListFields.includes(field) ? select("list", "List style", [["plain", "Plain text"], ["bullet", "Bullet points"]], style.list || "plain") : ""}
    <label class="check-field"><input type="checkbox" name="italic" data-tuition-format-control ${style.italic ? "checked" : ""} /> Italic</label>
    <label class="check-field"><input type="checkbox" name="underline" data-tuition-format-control ${style.underline ? "checked" : ""} /> Underline</label>
  </div>`;
}

function renderTuitionFormatPreview() {
  const previewTutor = {
    name: "Tutor name", role: "IGCSE tutor", initials: "TN", subjects: ["Physics", "Science"],
    yearGroups: ["Year 10", "Year 11"], qualifications: "Teaching qualification\nSubject qualification",
    experience: "Clear explanations and exam practice.\nSupport matched to the student’s needs.",
  };
  return renderTuitionPaper(state.tuitionFormattingField === "empty" ? [] : [previewTutor], "Physics", state.tuitionFormattingDraft || {}, true);
}

function captureTuitionFormat(form) {
  const data = new FormData(form);
  const field = state.tuitionFormattingField;
  const style = {
    weight: data.get("weight"), size: data.get("size"), align: data.get("align"),
    italic: data.has("italic"), underline: data.has("underline"), list: data.get("list") || "plain",
  };
  const draft = { ...state.tuitionFormattingDraft };
  if (style.weight === "default" && style.size === "default" && style.align === "left" &&
      !style.italic && !style.underline && style.list === "plain") delete draft[field];
  else draft[field] = style;
  state.tuitionFormattingDraft = window.SiteValidation.normaliseTuitionFormats(draft);
}

function openTuitionFormattingEditor() {
  state.tuitionFormattingDraft = window.SiteValidation.normaliseTuitionFormats(state.adminData.tuitionTextFormats || {});
  state.tuitionFormattingField = "heading";
  openModal(`<div class="modal-header"><h2>Format About the Tutor</h2><button class="icon-button" data-action="close-modal" aria-label="Close formatting editor">×</button></div>
    <p>Applies to every tuition page. Choose a part to format; settings apply to its whole text, not individual words. Tutor details stay unchanged.</p>
    <form id="admin-tuition-format-form">
      <div class="field"><label for="tuition-format-field">Text to format</label><select class="select" id="tuition-format-field" name="field" data-tuition-format-field>${Object.entries(tuitionTextFields).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></div>
      <div id="tuition-format-controls">${renderTuitionFormatControls()}</div>
      <div class="hero-actions"><button class="button" type="submit">Save formatting</button><button class="button secondary" type="button" data-action="reset-tuition-formatting">Reset to default</button></div>
      <p class="admin-content-note">Preview with example text. For bullet points, enter one qualification or experience item per line in the tutor editor.</p>
      <div class="tuition-format-preview" id="tuition-format-preview" aria-label="About the Tutor formatting preview">${renderTuitionFormatPreview()}</div>
    </form>`);
}

function openTutorEditor(id, { publicOnly = false } = {}) {
  const tutor = state.adminData?.tutors.find((item) => item.id === id);
  openModal(`
    <div class="modal-header"><h2>${publicOnly ? "Edit public tutor profile" : tutor ? "Edit tutor" : "Add tutor"}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <form id="admin-tutor-form" data-tutor="${tutor ? escapeHtml(tutor.id) : ""}" data-public-only="${publicOnly}">
      <div class="form-grid">
        <div class="field"><label for="tutor-name">Full name</label><input class="input" id="tutor-name" name="name" maxlength="100" value="${escapeHtml(tutor?.name || "")}" required /></div>
        <div class="field"><label for="tutor-role">Role or title</label><input class="input" id="tutor-role" name="role" maxlength="100" value="${escapeHtml(tutor?.role || "Tutor")}" required /></div>
        <div class="field"><label for="tutor-initials">Initials <span>(optional)</span></label><input class="input" id="tutor-initials" name="initials" maxlength="6" value="${escapeHtml(tutor?.initials || "")}" /><small>Leave blank to generate from the name.</small></div>
        <div class="field full"><label for="tutor-subjects">Subjects <span>(optional)</span></label><input class="input" id="tutor-subjects" name="subjects" maxlength="1600" value="${escapeHtml(tutor?.subjects?.join(", ") || "")}" /><small>Separate subjects with commas. Leave blank if coverage should be confirmed after an enquiry.</small></div>
        <div class="field full private-tutor-heading"><h3>Tuition profile</h3><p>These teaching details appear publicly only when “Show profile on tuition pages” is selected.</p></div>
        <div class="field full"><label for="tutor-qualifications">Qualifications</label><textarea class="textarea" id="tutor-qualifications" name="qualifications" maxlength="5000" rows="4">${escapeHtml(tutor?.qualifications || "")}</textarea></div>
        <div class="field full"><label for="tutor-experience">Experience</label><textarea class="textarea" id="tutor-experience" name="experience" maxlength="5000" rows="4">${escapeHtml(tutor?.experience || "")}</textarea></div>
        <fieldset class="application-choices field full"><legend>Year groups taught</legend><div class="application-choice-grid application-years">${applicationYears.map((year) => `<label><input type="checkbox" name="yearGroups" value="${year}" ${tutor?.yearGroups?.includes(year) ? "checked" : ""} /><span>${year}</span></label>`).join("")}</div></fieldset>
        <div class="field full"><label for="tutor-photo">Profile photo <span>(optional)</span></label>${tutor?.profilePhoto ? `<img class="admin-tutor-photo-preview" src="/api/admin/tutors/${encodeURIComponent(tutor.id)}/files/photo" alt="Current tutor photo" width="88" height="88" />` : ""}<input class="input file-input" id="tutor-photo" name="profilePhoto" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" aria-describedby="tutor-photo-help" /><small id="tutor-photo-help">JPG or PNG, up to 2 MB. Leave blank to keep the current photo.</small></div>
        <label class="check-field field full"><input type="checkbox" name="tuitionPublished" ${tutor?.tuitionPublished ? "checked" : ""} /> Show profile on tuition pages</label>
        <p class="admin-content-note field full">Choose at least one subject. Applications must be approved before their profiles can be shown.</p>
        ${publicOnly ? "" : `<div class="field full private-tutor-heading"><h3>Private contact details</h3><p>Only the owner can view these details. They are not shown on tuition pages and do not create a tutor login.</p></div>
        <div class="field full"><label for="tutor-email">Email</label><input class="input" id="tutor-email" name="email" type="email" maxlength="254" value="${escapeHtml(tutor?.email || "")}" /></div>
        <div class="field"><label for="tutor-dob">Date of birth</label><input class="input" id="tutor-dob" name="dateOfBirth" type="date" min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHtml(tutor?.dateOfBirth || "")}" /></div>
        <div class="field"><label for="tutor-mobile">Mobile number</label><input class="input" id="tutor-mobile" name="mobileNumber" type="tel" maxlength="30" value="${escapeHtml(tutor?.mobileNumber || "")}" /></div>
        <div class="field full"><label for="tutor-address">Address</label><textarea class="textarea" id="tutor-address" name="address" maxlength="500" rows="3">${escapeHtml(tutor?.address || "")}</textarea></div>`}
        <div class="field full"><button class="button" type="submit">${publicOnly ? "Save profile" : "Save tutor"}</button></div>
      </div>
    </form>
  `);
}

function openEnquirySubmission(id) {
  if (state.user?.role !== "admin") return;
  const enquiry = state.adminData?.enquiries?.find((item) => item.id === id);
  if (!enquiry) return;
  const value = (field, fallback = "Not provided") =>
    String(enquiry[field] ?? "").trim() ? enquiry[field] : fallback;
  const fields = [
    ["Parent or adult contact name", value("name")],
    ["Email", value("email")],
    ["Phone number", value("phone")],
    ["Student year group", value("year")],
    ["Subject", value("subject")],
    ["Preferred tutor", value("tutorName", "General enquiry")],
    ["Preferred days and times", value("time")],
    ["Learning goals or notes", value("notes", "No notes provided")],
  ];
  openModal(`
    <div class="modal-header"><h2 id="enquiry-submission-title">Tuition enquiry submission</h2><button class="icon-button" type="button" data-action="close-modal" aria-label="Close submission">×</button></div>
    <dl class="application-details">${fields.map(([label, detail]) =>
      `<dt>${label}</dt><dd>${escapeHtml(detail)}</dd>`).join("")}</dl>
    <div class="enquiry-quick-reply">
      <button class="button secondary small" type="button" data-action="quick-enquiry-reply" aria-expanded="false" aria-controls="enquiry-reply-form">Quick reply</button>
      <form id="enquiry-reply-form" data-enquiry="${escapeHtml(enquiry.id)}" hidden>
        <p>To: <strong>${escapeHtml(value("email"))}</strong></p>
        <div class="field"><label for="enquiry-reply-subject">Email subject</label><input class="input" id="enquiry-reply-subject" name="subject" value="${escapeHtml(`Re: ${value("subject", "Your")} tuition enquiry — IGCSE Library`.slice(0, 160))}" maxlength="160" required></div>
        <div class="field"><label for="enquiry-reply-message">Your reply</label><textarea class="textarea" id="enquiry-reply-message" name="message" rows="7" maxlength="5000" placeholder="Write your reply to the customer…" required></textarea></div>
        ${state.adminData.enquiryEmailConfigured === false ? '<p class="admin-content-note">Email sending is not configured. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and MAIL_FROM in the private environment settings, then restart the website.</p>' : ""}
        <p id="enquiry-reply-error" role="alert" hidden></p>
        <p id="enquiry-reply-status" role="status" hidden></p>
        <div class="admin-form-actions">
          <button class="button" type="submit" ${state.adminData.enquiryEmailConfigured === false ? "disabled" : ""}>Send email</button>
          <button class="button secondary" type="button" data-action="new-enquiry-reply" hidden>Compose another email</button>
        </div>
      </form>
    </div>
  `, { labelledBy: "enquiry-submission-title" });
}

async function sendEnquiryReply(form) {
  if (form.dataset.sending === "true") return;
  const button = form.querySelector('button[type="submit"]');
  const errorMessage = form.querySelector("#enquiry-reply-error");
  const status = form.querySelector("#enquiry-reply-status");
  const another = form.querySelector("[data-action='new-enquiry-reply']");
  const subject = form.elements.namedItem("subject");
  const message = form.elements.namedItem("message");
  const ownerId = state.user?.id;
  errorMessage.hidden = true;
  status.hidden = true;
  try {
    if (state.user?.role !== "admin") throw Object.assign(new Error("Admin sign-in is required."), { status: 401 });
    if (state.adminData?.enquiryEmailConfigured === false) {
      throw Object.assign(new Error("Email sending is not configured. Add the SMTP settings first."), { status: 503 });
    }
    if (!subject.value.trim() || subject.value.length > 160 || /[\p{Cc}\u2028\u2029]/u.test(subject.value)) {
      throw Object.assign(new Error("Enter an email subject of up to 160 characters on one line."), { status: 400, field: "subject" });
    }
    if (!message.value.trim() || message.value.length > 5000) {
      throw Object.assign(new Error("Enter a reply message of up to 5,000 characters."), { status: 400, field: "message" });
    }
    // Keep the same reference if a response is lost; checking again must not resend.
    form.replyPayload ||= { requestId: crypto.randomUUID(), subject: subject.value, message: message.value };
    form.dataset.sending = "true";
    button.disabled = true;
    button.textContent = "Sending…";
    subject.readOnly = true;
    message.readOnly = true;
    const result = await api(`/api/admin/enquiries/${encodeURIComponent(form.dataset.enquiry)}/reply`, {
      method: "POST", body: JSON.stringify(form.replyPayload),
    });
    if (state.user?.id !== ownerId || state.user?.role !== "admin") return;
    const enquiry = state.adminData?.enquiries?.find((item) => item.id === form.dataset.enquiry);
    if (enquiry) {
      enquiry.replies ||= [];
      const existing = enquiry.replies.find((item) => item.id === result.reply.id);
      if (existing) Object.assign(existing, result.reply);
      else enquiry.replies.push(result.reply);
    }
    if (!document.contains(form)) return;
    status.textContent = result.message;
    status.hidden = false;
    button.textContent = "Check email status";
    button.hidden = result.reply.status !== "sending";
    another.hidden = result.reply.status === "sending";
  } catch (error) {
    if (state.user?.id !== ownerId || state.user?.role !== "admin" || !document.contains(form)) return;
    errorMessage.textContent = error.status
      ? error.message
      : "The email result could not be confirmed. Use Check email status before composing another email, to avoid duplicates.";
    errorMessage.hidden = false;
    if (error.status) {
      delete form.replyPayload;
      subject.readOnly = false;
      message.readOnly = false;
      button.textContent = "Send email";
      if (["subject", "message"].includes(error.field)) form.elements.namedItem(error.field)?.focus();
    } else {
      button.textContent = "Check email status";
      another.hidden = true;
    }
  } finally {
    delete form.dataset.sending;
    if (state.user?.id === ownerId && state.user?.role === "admin" && document.contains(form)) {
      button.disabled = state.adminData?.enquiryEmailConfigured === false;
    }
  }
}

function openApplicationReview(id) {
  const tutor = state.adminData?.tutors.find((item) => item.id === id && item.applicationId);
  if (!tutor) return;
  const emails = state.adminData.applicationEmails?.[tutor.applicationId];
  openModal(`
    <div class="modal-header"><h2>Tutor application</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <div class="application-review-heading">${tutor.profilePhoto ? `<img src="/api/admin/tutors/${encodeURIComponent(id)}/files/photo" alt="Applicant profile photo" width="96" height="96" />` : `<div class="admin-tutor-avatar"><span aria-hidden="true">${escapeHtml(tutor.initials)}</span></div>`}<div><h3>${escapeHtml(tutor.name)}</h3><span class="status">${capitalize(tutor.applicationStatus)}</span><p>Applied ${formatDate(tutor.appliedAt)}</p>${tutor.profilePhoto ? "" : "<p>No profile photo provided.</p>"}</div></div>
    <dl class="application-details">
      <dt>Email address</dt><dd>${escapeHtml(tutor.email)}</dd>
      <dt>Phone number</dt><dd>${escapeHtml(tutor.mobileNumber)}</dd>
      <dt>Qualifications</dt><dd>${escapeHtml(tutor.qualifications)}</dd>
      <dt>Experience</dt><dd>${escapeHtml(tutor.experience)}</dd>
      <dt>Subjects taught</dt><dd>${escapeHtml(tutor.subjects.join(", "))}</dd>
      <dt>Year groups taught</dt><dd>${escapeHtml(tutor.yearGroups.join(", "))}</dd>
    </dl>
    <p><a class="button secondary small" href="/api/admin/tutors/${encodeURIComponent(id)}/files/resume">Download CV: ${escapeHtml(tutor.resume.name)}</a></p>
    <p class="admin-content-note">Only the owner can access these files. A Word document may contain unsafe content; do not enable macros when opening an applicant’s CV.</p>
    <div class="application-email-status"><h3>Application emails</h3><p>Owner notification: ${emails?.admin.status === "sent" ? "accepted by email provider" : "pending"}<br />Applicant confirmation: ${emails?.applicant.status === "sent" ? "accepted by email provider" : "pending"}</p>
      ${state.adminData.applicationEmailConfigured ? '<p class="admin-content-note">Provider acceptance does not guarantee inbox delivery. Check spam and your email provider if a message does not arrive.</p>' : '<p class="admin-content-note">Add the email settings to the private .env file to send queued emails.</p>'}
      <button class="button secondary small" data-action="retry-application-emails" data-tutor="${escapeHtml(id)}">Retry pending emails</button>
    </div>
    ${tutor.applicationStatus === "pending" ? `<div class="hero-actions"><button class="button" data-action="decide-application" data-tutor="${escapeHtml(id)}" data-status="approved">Approve application</button><button class="button secondary" data-action="decide-application" data-tutor="${escapeHtml(id)}" data-status="declined">Decline application</button></div><p class="admin-content-note">Approval only adds the applicant to your private tutor roster. It does not create login access.</p>` : ""}
  `);
}

function openSubjectEditor(id) {
  const subject = state.adminData?.subjects.find((item) => item.id === id);
  openModal(`
    <div class="modal-header"><h2>${subject ? "Edit subject" : "Add subject"}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <form id="admin-subject-form" data-subject="${subject ? escapeHtml(subject.id) : ""}">
      <div class="form-grid">
        <div class="field"><label for="subject-name">Subject name</label><input class="input" id="subject-name" name="name" maxlength="80" value="${escapeHtml(subject?.name || "")}" required /></div>
        <div class="field"><label for="subject-symbol">Icon or symbol</label><input class="input" id="subject-symbol" name="symbol" maxlength="12" value="${escapeHtml(subject?.symbol || "✦")}" required /><small>Use a short symbol or emoji, such as ∫, λ or 🧬.</small></div>
        <div class="field full"><label for="subject-description">Card description</label><textarea class="textarea" id="subject-description" name="description" maxlength="240" required>${escapeHtml(subject?.description || "")}</textarea></div>
        <div class="field full"><label for="subject-status">Availability</label><select class="select" id="subject-status" name="status"><option value="available" ${subject?.status === "available" ? "selected" : ""}>Available now</option><option value="coming-soon" ${!subject || subject.status === "coming-soon" ? "selected" : ""}>Coming soon</option></select></div>
        <label class="check-field"><input type="checkbox" name="published" ${subject?.published ? "checked" : ""} /> Show on homepage</label>
        <p class="admin-content-note field full">New subjects start hidden. When ready, choose an availability and tick “Show on homepage”. For available subjects, use the same subject name in Materials so browsing finds the correct resources.</p>
        <div class="field full"><button class="button" type="submit">Save subject</button></div>
      </div>
    </form>
  `);
}

async function changeSubjectDisplay(target) {
  if (state.adminSubjectSaving) return;
  const list = state.adminData.subjects;
  const index = list.findIndex((subject) => subject.id === target.dataset.subject);
  if (index < 0) return;
  state.adminSubjectSaving = true;
  target.disabled = true;
  try {
    if (target.dataset.action === "toggle-subject") {
      await api(`/api/admin/subjects/${encodeURIComponent(list[index].id)}`, {
        method: "PUT",
        body: JSON.stringify({ published: !list[index].published }),
      });
    } else {
      const destination = index + Number(target.dataset.direction);
      if (destination < 0 || destination >= list.length) return;
      const ids = list.map((subject) => subject.id);
      [ids[index], ids[destination]] = [ids[destination], ids[index]];
      await api("/api/admin/subjects/order", {
        method: "PUT",
        body: JSON.stringify({ ids }),
      });
    }
    await loadCatalog();
    await loadAdminData(true);
    showToast(target.dataset.action === "toggle-subject" ? "Subject visibility saved." : "Subject order saved.");
  } catch (error) {
    showToast(error.message);
    await loadAdminData(true);
  } finally {
    state.adminSubjectSaving = false;
    if (document.contains(target)) target.disabled = false;
  }
}

function openPlanEditor(id) {
  const plan = state.adminData?.plans.find((item) => item.id === id);
  openModal(`
    <div class="modal-header"><h2>${plan ? "Edit plan" : "Create plan"}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <form id="admin-plan-form" data-plan="${plan ? escapeHtml(plan.id) : ""}">
      <div class="form-grid">
        <div class="field"><label for="plan-name">Plan name</label><input class="input" id="plan-name" name="name" value="${escapeHtml(plan?.name || "")}" required /></div>
        <div class="field"><label for="plan-id">Internal ID</label><input class="input" id="plan-id" name="id" value="${escapeHtml(plan?.id || "")}" ${plan ? "disabled" : ""} required /></div>
        <div class="field"><label for="plan-years">Included years</label><input class="input" id="plan-years" name="years" value="${escapeHtml(plan?.years || "")}" required /></div>
        <div class="field"><label for="plan-monthly">Monthly price (RM)</label><input class="input" id="plan-monthly" name="monthly" type="number" min="0" step="1" value="${plan?.monthly ?? ""}" required /></div>
        <div class="field"><label for="plan-annual">Annual price (RM) — automatic</label><input class="input" id="plan-annual" type="text" value="${plan ? Number(plan.annual).toFixed(2) : ""}" readonly aria-describedby="plan-annual-help" /><small id="plan-annual-help">Calculated with the ${Number(state.adminData.annualDiscountPercent ?? 10)}% annual discount. Change the discount under Plans &amp; Pricing → Subscription.</small></div>
        <div class="field full"><label for="plan-features">Features, one per line</label><textarea class="textarea" id="plan-features" name="features">${escapeHtml((plan?.features || []).join("\n"))}</textarea></div>
        <label class="check-field"><input type="checkbox" name="featured" ${plan?.featured ? "checked" : ""} /> Feature this plan</label>
        <label class="check-field"><input type="checkbox" name="published" ${plan?.published ?? true ? "checked" : ""} /> Publish this plan</label>
        <div class="field full"><button class="button" type="submit">Save plan</button></div>
      </div>
    </form>
  `);
}

function openMaterialEditor(id) {
  const data = state.user?.role === "tutor" ? state.staffData : state.adminData;
  const item = data?.resources.find((resource) => Number(resource.id) === Number(id));
  openModal(`
    <div class="modal-header"><h2>${item ? "Edit material" : "Add material"}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <form id="admin-material-form" data-resource="${item?.id || ""}">
      <div class="form-grid">
        <div class="field full"><label for="material-title">Title</label><input class="input" id="material-title" name="title" value="${escapeHtml(item?.title || "")}" required /></div>
        <div class="field"><label for="material-stage">Key stage</label><select class="select" id="material-stage" name="stage">${["KS3", "KS4"].map((value) => `<option ${item?.stage === value ? "selected" : ""}>${value}</option>`).join("")}</select></div>
        <div class="field"><label for="material-year">Year</label><select class="select" id="material-year" name="year">${["Year 7", "Year 8", "Year 9", "Year 10", "Year 11"].map((value) => `<option ${item?.year === value ? "selected" : ""}>${value}</option>`).join("")}</select></div>
        <div class="field"><label for="material-subject">Subject</label><input class="input" id="material-subject" name="subject" value="${escapeHtml(item?.subject || "")}" required /></div>
        <div class="field"><label for="material-type">Resource type</label><input class="input" id="material-type" name="type" value="${escapeHtml(item?.type || "")}" required /></div>
        <div class="field full"><label for="material-topic">Topic</label><input class="input" id="material-topic" name="topic" value="${escapeHtml(item?.topic || "")}" required /></div>
        <div class="field full"><label for="material-description">Description</label><textarea class="textarea" id="material-description" name="description" required>${escapeHtml(item?.description || "")}</textarea></div>
        <div class="field full"><label for="material-file">PDF file${item ? " <span>(optional)</span>" : ""}</label><input class="input file-input" id="material-file" name="file" type="file" accept="application/pdf,.pdf" aria-describedby="material-file-help" ${item ? "" : "required"} /><small id="material-file-help">${item?.storedFile ? `Current PDF: ${escapeHtml(item.fileName || "Uploaded PDF")}. Leave this blank to keep it, or choose a PDF to replace it.` : item ? "No PDF uploaded yet. You can save your changes without uploading one." : "Upload an unlocked PDF. Customers will view its actual pages."} Maximum 8 MB and 100 pages.</small></div>
        <label class="check-field"><input type="checkbox" name="answers" ${item?.answers ?? true ? "checked" : ""} /> Answers included</label>
        <label class="check-field"><input type="checkbox" name="published" ${item?.published ?? true ? "checked" : ""} /> Publish this material</label>
        <div class="field full"><button class="button" type="submit">Save material</button></div>
      </div>
    </form>
  `);
}

async function changeMaterialPublication(target) {
  const user = state.user;
  if (!user || !["admin", "tutor"].includes(user.role)) return;
  const data = user.role === "tutor" ? state.staffData : state.adminData;
  const id = Number(target.dataset.resource);
  const item = data?.resources.find((resource) => Number(resource.id) === id);
  if (!item || materialPublicationSaving.has(id)) return;
  if (user.role === "admin") {
    const draft = ownerPublicationDraft();
    if (draft.saving) return;
    const previous = draft.changes[id]?.previous ?? Boolean(item.published);
    const published = !(draft.changes[id]?.published ?? Boolean(item.published));
    if (published === previous) delete draft.changes[id];
    else draft.changes[id] = { id, previous, published };
    draft.error = "";
    render({ preserveScroll: true });
    document.querySelector(`[data-action="toggle-material-publication"][data-resource="${id}"]`)?.focus?.();
    return;
  }
  const published = !item.published;
  const restoreFocus = document.activeElement === target;
  materialPublicationSaving.add(id);
  target.disabled = true;
  try {
    const base = user.role === "tutor" ? "/api/staff/materials" : "/api/admin/materials";
    const result = await api(`${base}/${id}`, {
      method: "PUT",
      body: JSON.stringify({ published }),
    });
    if (state.user?.id !== user.id || state.user?.role !== user.role) return;
    Object.assign(item, result.resource);
    if (data.metrics) data.metrics.publishedMaterials = data.resources.filter((resource) => resource.published).length;
    await loadCatalog();
    if (state.user?.id === user.id && state.user?.role === user.role) {
      showToast(item.published ? "Material published." : "Material unpublished.");
    }
  } catch (error) {
    if (state.user?.id === user.id && state.user?.role === user.role) showToast(error.message);
  } finally {
    materialPublicationSaving.delete(id);
    target.disabled = false;
    if (state.user?.id === user.id && state.user?.role === user.role &&
        ["admin", "tutor-dashboard"].includes(getRoute().route)) {
      render();
      if (restoreFocus) document.querySelector(`[data-action="toggle-material-publication"][data-resource="${id}"]`)?.focus();
    }
  }
}

function ownerPublicationDraft() {
  if (!state.materialPublicationDraft || state.materialPublicationDraft.ownerId !== state.user?.id) {
    state.materialPublicationDraft = { ownerId: state.user?.id, changes: {}, saving: false, error: "" };
  }
  return state.materialPublicationDraft;
}

async function saveOwnerPublication() {
  if (state.user?.role !== "admin" || !state.adminData) return;
  const userId = state.user.id, draft = ownerPublicationDraft(), data = state.adminData;
  if (draft.saving || !Object.keys(draft.changes).length) return;
  draft.saving = true;
  draft.error = "";
  render({ preserveScroll: true });
  const stillOwner = () => state.user?.id === userId && state.user?.role === "admin" && state.materialPublicationDraft === draft;
  try {
    const body = window.SiteValidation.normaliseMaterialPublication({ changes: Object.values(draft.changes) });
    const result = await api("/api/admin/material-publication", { method: "PUT", body: JSON.stringify(body) });
    if (!stillOwner()) return;
    for (const resource of result.resources) {
      for (const list of new Set([data.resources, state.adminData?.resources])) {
        const current = list?.find((item) => Number(item.id) === Number(resource.id));
        if (current) Object.assign(current, resource);
      }
    }
    for (const snapshot of new Set([data, state.adminData])) {
      if (snapshot?.metrics) snapshot.metrics.publishedMaterials = snapshot.resources.filter((item) => item.published).length;
    }
    draft.changes = {};
    await loadCatalog();
    if (stillOwner()) showToast("Publication changes saved.");
  } catch (error) {
    if (stillOwner()) { draft.error = error.message; showToast(error.message); }
  } finally {
    draft.saving = false;
    if (stillOwner() && getRoute().route === "admin") render({ preserveScroll: true });
  }
}

function addMaterialSubjectToGroup(year, name, code = "") {
  if (state.user?.role !== "admin" || !state.adminData || !window.SiteValidation.materialYears().includes(year)) return;
  const draft = materialSubjectGroupDraft(state.adminData, year);
  if (draft.saving) return;
  const stage = window.SiteValidation.materialStageForYear(year);
  const checked = window.SiteValidation.normaliseMaterialSubjectGroup({
    stage, year, subjects: [{ name, code }], baseIds: [],
  }).subjects[0];
  const existing = window.SiteValidation.findMaterialSubject(state.adminData.materialSubjects || [], checked.name);
  if (existing && checked.code && checked.code !== existing.code) throw new Error("Use the existing subject's syllabus code, or leave it blank.");
  const item = existing ? { name: existing.name, code: existing.code || "" } : checked;
  if (draft.subjects.some((subject) => subject.name.toLowerCase() === item.name.toLowerCase())) throw new Error("This subject is already in this year group.");
  if (draft.subjects.length >= 100) throw new Error("Choose up to 100 subjects.");
  draft.subjects.push(item);
  draft.error = "";
  render({ preserveScroll: true });
}

function removeMaterialSubjectFromGroup(year, index) {
  if (state.user?.role !== "admin" || !state.adminData || !window.SiteValidation.materialYears().includes(year)) return;
  const draft = materialSubjectGroupDraft(state.adminData, year);
  if (draft.saving || !Number.isInteger(index) || index < 0 || index >= draft.subjects.length) return;
  draft.subjects.splice(index, 1);
  draft.error = "";
  render({ preserveScroll: true });
  document.querySelector(`[data-action="save-material-subject-group"][data-year="${year}"]`)?.focus();
}

async function saveMaterialSubjectGroup(year) {
  if (state.user?.role !== "admin" || !state.adminData || !window.SiteValidation.materialYears().includes(year)) return;
  const ownerId = state.user.id, data = state.adminData;
  const draft = materialSubjectGroupDraft(data, year);
  if (Object.values(state.materialSubjectDrafts).some((item) => item.saving) || !materialSubjectGroupDirty(draft)) return;
  draft.saving = true;
  draft.error = "";
  render({ preserveScroll: true });
  try {
    const body = window.SiteValidation.normaliseMaterialSubjectGroup({
      stage: window.SiteValidation.materialStageForYear(year), year, subjects: draft.subjects, baseIds: draft.baseIds,
    });
    const result = await api("/api/admin/material-subject-groups", {
      method: "PUT", body: JSON.stringify(body),
    });
    if (state.user?.id !== ownerId || state.user?.role !== "admin" ||
        state.materialSubjectDrafts[year] !== draft) return;
    data.materialSubjects = result.materialSubjects;
    if (state.adminData) state.adminData.materialSubjects = result.materialSubjects;
    materialSubjects = result.materialSubjects;
    draft.original = draft.subjects.map((item) => ({ ...item }));
    draft.baseIds = result.materialSubjects.filter((subject) =>
      window.SiteValidation.materialSubjectAvailable(subject, "", year)).map((subject) => subject.id);
    showToast(`Subjects saved for ${body.stage}, ${year}.`);
  } catch (error) {
    if (state.user?.id === ownerId && state.user?.role === "admin" && state.materialSubjectDrafts[year] === draft) {
      draft.error = error.message;
      showToast(error.message);
    }
  } finally {
    draft.saving = false;
    if (state.user?.id === ownerId && state.user?.role === "admin" && state.materialSubjectDrafts[year] === draft && getRoute().route === "admin") {
      render({ preserveScroll: true });
      document.querySelector(`#material-group-name-${year.replace(" ", "-")}`)?.focus();
    }
  }
}

function openPdfRemovalConfirmation(id, { chapter = false } = {}) {
  const data = state.user?.role === "tutor" ? state.staffData : state.adminData;
  const item = data?.resources.find((resource) => Number(resource.id) === Number(id));
  if (!item?.storedFile) return;
  const keepAction = chapter ? `data-action="edit-chapter-price" data-resource="${item.id}"` : 'data-action="close-modal"';
  openModal(`
    <div class="modal-header"><h2>Remove PDF?</h2><button class="icon-button" ${keepAction} aria-label="Close">×</button></div>
    <p>Remove <strong>${escapeHtml(item.fileName || "the uploaded PDF")}</strong> from ${escapeHtml(item.title)}?</p>
    <p>The material's details and publication setting will stay. Its PDF status will return to <strong>PDF not uploaded</strong>, and customers cannot open it.</p>
    ${chapter ? "<p>Saved prices, purchases and invoices stay. Existing buyers cannot open this chapter until another PDF is uploaded. Removing the PDF does not save any unsaved price changes.</p>" : ""}
    <p class="admin-content-note">A private copy is kept for recovery. You can upload another PDF later.</p>
    <div class="hero-actions"><button class="button secondary" ${keepAction}>Keep PDF</button><button class="button" data-action="confirm-remove-material-pdf" data-resource="${item.id}" ${chapter ? 'data-return-chapter="true"' : ""}>Remove PDF</button></div>
  `);
}

async function removeUploadedPdf(target) {
  const user = state.user;
  if (!user || !["admin", "tutor"].includes(user.role)) return;
  const resourceId = Number(target.dataset.resource);
  const returnToChapter = target.dataset.returnChapter === "true";
  target.disabled = true;
  try {
    const base = user.role === "tutor" ? "/api/staff/materials" : "/api/admin/materials";
    await api(`${base}/${resourceId}/pdf`, { method: "DELETE" });
    if (state.user?.id !== user.id || state.user?.role !== user.role) return;
    closeModal();
    await Promise.all([user.role === "tutor" ? loadStaffData() : loadAdminData(true), loadCatalog()]);
    if (state.user?.id !== user.id || state.user?.role !== user.role) return;
    if (returnToChapter && user.role === "admin") openChapterPriceEditor(resourceId);
    showToast("PDF removed. PDF not uploaded.");
  } catch (error) {
    showToast(error.message);
  } finally {
    target.disabled = false;
  }
}

function openAccessEditor(customerId) {
  const customer = state.adminData?.customers.find((item) => item.id === customerId);
  if (!customer || customerAccountStatus(customer) !== "active") return;
  openModal(`
    <div class="modal-header"><div><h2>Manage customer access</h2><p>${escapeHtml(customer.name)} · ${escapeHtml(customer.email)}</p></div><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <form id="admin-access-form" data-customer="${escapeHtml(customer.id)}">
      <div class="form-grid">
        <div class="field full"><label for="access-plan">Subscription plan</label><select class="select" id="access-plan" name="planId">${state.adminData.plans.map((plan) => `<option value="${escapeHtml(plan.id)}" ${customer.subscription?.planId === plan.id ? "selected" : ""}>${escapeHtml(plan.name)}</option>`).join("")}</select></div>
        <div class="field"><label for="access-billing">Billing</label><select class="select" id="access-billing" name="billing"><option value="monthly" ${customer.subscription?.billing !== "annual" ? "selected" : ""}>Monthly</option><option value="annual" ${customer.subscription?.billing === "annual" ? "selected" : ""}>Annual</option></select></div>
        <div class="field"><label for="access-status">Status</label><select class="select" id="access-status" name="status">${["active", "past_due", "cancelled"].map((status) => `<option value="${status}" ${customer.subscription?.status === status ? "selected" : ""}>${capitalize(status.replace("_", " "))}</option>`).join("")}</select></div>
        <div class="field full"><button class="button" type="submit">Save customer access</button></div>
      </div>
    </form>
  `);
}

function renderInfo(route) {
  const item = websitePages[route];
  if (!item) return renderNotFound();
  const paragraphs = (body) => escapeHtml(body).split(/\n[ \t]*\n/).map((part) => `<p class="website-page-text">${part}</p>`).join("");
  const contact = route === "contact" ? `<h2>Contact</h2><p class="website-page-text">Email <a href="mailto:${escapeHtml(item.email)}">${escapeHtml(item.email)}</a>${item.phone ? `<br>Phone ${escapeHtml(item.phone)}` : ""}<br>${escapeHtml(item.hours)}</p>${item.sections.length ? "<h2>Frequently asked questions</h2>" : ""}` : "";
  return `<div class="page-shell"><header class="page-header"><h1>${escapeHtml(item.title)}</h1><p class="website-page-text">${escapeHtml(item.intro)}</p></header><section class="section" style="padding-top:24px"><div class="prose website-page-content">${contact}${item.sections.map((section) => `<${route === "contact" ? "h3" : "h2"}>${escapeHtml(section.heading)}</${route === "contact" ? "h3" : "h2"}>${paragraphs(section.body)}`).join("")}</div></section></div>`;
}

function renderNotFound() {
  return `<div class="page-shell"><section class="section"><div class="empty-state"><h1 style="margin-right:auto;margin-left:auto;font-size:3rem">Page not found</h1><p>The page may have moved. Start again from the library homepage.</p><a class="button" href="#/home">Go home</a></div></section></div>`;
}

function render({ preserveScroll = false } = {}) {
  window.GoogleSignIn?.reset();
  const current = getRoute();
  const recoveryRoute = ["forgot-password", "reset-password"].includes(current.route);
  const route = inactiveCustomer() && !recoveryRoute ? "reactivate-account" : current.route;
  const params = current.params;
  if (inactiveCustomer() && current.route !== route) {
    closeModal();
    window.history?.replaceState(null, "", "#/reactivate-account");
  }
  if (state.maintenance.enabled && state.user?.role !== "admin" && !["admin", "verify-email", "forgot-password", "reset-password"].includes(route)) {
    location.replace("/" + location.hash);
    return;
  }
  renderHeader();
  renderFooter();
  const views = {
    home: () => renderHome(),
    materials: () => renderMaterials(params),
    trials: () => renderTrials(),
    pricing: () => renderPricing(params),
    chapters: () => renderChapters(params),
    cart: () => renderCart(),
    "chapter-success": () => renderChapterSuccess(params),
    tuition: () => renderTuition(params),
    request: () => renderRequest(params),
    "be-a-tutor": () => renderTutorApplication(),
    signin: () => renderSignIn(params),
    "forgot-password": () => renderForgotPassword(),
    "reset-password": () => renderResetPassword(params),
    "verify-email": () => renderEmailVerification(params),
    "reactivate-account": () => renderAccountLifecycle(),
    "account-deactivated": () => renderAccountClosed(),
    "account-deleted": () => renderAccountClosed(),
    "change-password": () => renderChangePassword(),
    profile: () => renderProfile(),
    "tutor-dashboard": () => renderTutorDashboard(),
    checkout: () => renderCheckout(params),
    library: () => renderLibrary(),
    invoice: () => renderInvoice(params),
    success: () => renderSuccess(),
    admin: () => renderAdmin(),
    about: () => renderInfo("about"),
    contact: () => renderInfo("contact"),
    policies: () => renderInfo("policies"),
  };
  main.innerHTML = (!["verify-email", "signin", "admin", "forgot-password", "reset-password", "reactivate-account", "account-deactivated", "account-deleted"].includes(route) ? renderVerificationNotice() : "") +
    (views[route] || renderNotFound)();
  document.body.classList.toggle("invoice-open", route === "invoice");
  prepareForms(main);
  const googleRoot = main.querySelector?.('[data-google-intent="signin"]');
  if (googleRoot && window.GoogleSignIn) {
    void window.GoogleSignIn.mount(googleRoot, { api, onSuccess: completeCustomerSignIn });
  }
  clearInterval(countdownTimer);
  updateCountdown();
  countdownTimer = setInterval(updateCountdown, 1000);
  document.title = `${route === "home" ? "" : `${!views[route] ? "Page not found" : route === "pricing" && !state.subscriptionsEnabled ? "Buy materials" : route === "be-a-tutor" ? "Be a tutor" : route === "tutor-dashboard" ? "Tutor dashboard" : route === "change-password" ? "Change password" : route === "verify-email" ? "Verify email" : route === "forgot-password" ? "Forgot password" : route === "reset-password" ? "Reset password" : capitalize(route)} · `}IGCSE Library`;
  if (!preserveScroll) window.scrollTo({ top: 0, behavior: "instant" });
}

function openResourceModal(id) {
  const item = resources.find((resource) => resource.id === Number(id));
  if (!item) return;
  openModal(`
    <div class="modal-header"><div><div class="tag-row"><span class="tag">${escapeHtml(item.stage)}</span><span class="tag">${escapeHtml(item.year)}</span></div><h2>${escapeHtml(item.title)}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
    <p>${escapeHtml(item.description)}</p>
    <div class="summary-row"><span>Subject</span><strong>${escapeHtml(item.subject)}</strong></div>
    <div class="summary-row"><span>Resource type</span><strong>${escapeHtml(item.type)}</strong></div>
    <div class="summary-row"><span>Topic</span><strong>${escapeHtml(item.topic)}</strong></div>
    <div class="summary-row"><span>Solutions</span><strong>${item.answers ? "Included" : "Not included"}</strong></div>
    ${item.code ? `<div class="summary-row"><span>Syllabus and session</span><strong>${escapeHtml(item.code)} · ${escapeHtml(item.session)}</strong></div>` : ""}
    <div class="hero-actions">
      ${materialViewerButton(item)}
      ${chapterAvailable(item) && !materialIsIncluded(item) ? `<span class="resource-cart-price">${invoiceMoney(Math.round(item.chapterPrice * 100), "myr")}</span>${materialCartButton(item)}` : ""}
      ${!materialIsIncluded(item) ? `<a class="button secondary" href="${!state.subscriptionsEnabled && item.chapterEnabled && item.hasPdf ? chapterPurchaseUrl(item) : "#/pricing"}" data-action="close-modal">${state.subscriptionsEnabled ? "View subscription plans" : "View purchase options"}</a>` : ""}
      <button class="button secondary" data-action="close-modal">Close</button>
    </div>
  `);
}

function openMaterialDisclaimer(item) {
  openModal(`
    <div class="modal-header"><h2 id="material-disclaimer-title">Before you view</h2><button class="icon-button" type="button" data-action="close-modal" aria-label="Close disclaimer">×</button></div>
    <p id="material-disclaimer-message">This material is licensed to IGCSE Library Hub. Sharing or redistribution is strictly prohibited.</p>
    <div class="hero-actions material-disclaimer-actions">
      <button class="button secondary" type="button" data-action="close-modal">Cancel</button>
      <button class="button" type="button" data-action="accept-material-disclaimer" data-resource="${item.id}">I understand — View material</button>
    </div>
  `);
  pendingMaterialDisclaimer = { resourceId: item.id, userId: state.user.id };
  const dialog = modalRoot.querySelector('[role="dialog"]');
  dialog.setAttribute("aria-labelledby", "material-disclaimer-title");
  dialog.setAttribute("aria-describedby", "material-disclaimer-message");
}

async function openViewer(id, { licenseAccepted = false } = {}) {
  if (inactiveCustomer()) { closeModal(); go("reactivate-account"); return; }
  const item = resources.find((resource) => resource.id === Number(id)) ||
    state.chapters.resources.find((resource) => resource.id === Number(id));
  if (!item) return;
  const generation = ++viewerGeneration;
  let metadata;
  try {
    metadata = await api(`/api/materials/${item.id}/viewer`);
    metadata.purchaseHref = chapterPurchaseUrl(item);
  } catch (error) {
    showToast(error.message);
    return;
  }
  if (generation !== viewerGeneration) return;
  const sample = metadata.accessMode === "sample";
  if (!sample && state.user?.role === "customer" && !licenseAccepted) {
    openMaterialDisclaimer(item);
    return;
  }
  modalReturnFocus = document.activeElement;
  modalRoot.innerHTML = `
    <div class="modal-backdrop viewer-backdrop" role="dialog" aria-modal="true" aria-labelledby="viewer-title">
      <div class="modal viewer pdf-viewer" data-resource="${item.id}" data-access-mode="${sample ? "sample" : "full"}">
        <div class="viewer-toolbar">
          <div class="viewer-title-block"><span>${sample ? "Sample preview" : "Reading room"}</span><h2 id="viewer-title">${escapeHtml(item.title)}</h2></div>
          <div class="viewer-controls">
            <button class="print-control" data-pdf-action="print" aria-label="${sample ? "Print sample" : "Print material"}">
              <span>${sample ? "Print sample" : "Print"}</span>
            </button>
            <button class="viewer-close" data-action="close-modal" aria-label="Close viewer">×</button>
          </div>
        </div>
        <div class="pdf-zoom-toolbar">
          <div class="viewer-text-controls" role="group" aria-label="PDF zoom">
            <button type="button" data-pdf-action="zoom-out" aria-label="Zoom out" title="Make PDF pages smaller">Zoom out</button>
            <output id="pdf-zoom-level" aria-label="Zoom level" aria-live="polite">100%</output>
            <button type="button" data-pdf-action="zoom-in" aria-label="Zoom in" title="Make PDF pages larger">Zoom in</button>
            <button type="button" data-pdf-action="fit" aria-label="Fit page" title="Fit the PDF to the viewer width">Fit page</button>
          </div>
        </div>
        ${sample ? `<div class="pdf-sample-notice" role="note"><div>
          <p>${metadata.pageCount === 1 ? "One-page sample" : "Page 1 and the top half of page 2 are readable"}</p>
          <span>${metadata.subscriptionsEnabled ? `Full access requires ${escapeHtml(metadata.requiredPlanName)} or Complete Library, or an individual purchase where available.` : metadata.individualPurchaseAvailable ? "Buy this material once to read the whole document." : "This material is not available for individual purchase yet."}</span>
        </div><a href="${metadata.individualPurchaseAvailable ? metadata.purchaseHref : metadata.subscriptionsEnabled ? "#/pricing" : "#/chapters"}" class="pdf-sample-plans" data-action="close-modal">${metadata.individualPurchaseAvailable ? "Buy material" : metadata.subscriptionsEnabled ? "View plans" : "Browse materials"}</a></div>` : ""}
        <div class="pdf-navigation">
          <button type="button" data-pdf-action="previous" aria-label="Previous PDF page">Previous</button>
          <label for="pdf-page-number">Page</label><input id="pdf-page-number" type="number" value="1" min="1" aria-label="PDF page number" /><span id="pdf-page-total"></span>
          <button type="button" data-pdf-action="next" aria-label="Next PDF page">Next</button>
        </div>
        <div class="document-stage" tabindex="0" role="region" aria-label="${sample ? "Scroll through the document sample" : "Material content"}">
          <div class="pdf-page-frame"></div>
          <div id="pdf-accessible-text" class="sr-only" role="document" aria-label="PDF page text"></div>
        </div>
        <p id="pdf-viewer-status" class="pdf-viewer-status" role="status">Loading PDF…</p>
        <div class="viewer-bottom-note">${sample ? "Scroll through all pages. Locked content stays blurred, including when printing the sample." : "Read online or print for personal use."} Direct downloads are not available.</div>
        <div class="pdf-print-stack"></div><p class="pdf-print-instructions">Use the viewer’s ${sample ? "Print sample" : "Print"} button to prepare the permitted pages before printing.</p>
      </div>
    </div>
  `;
  document.body.classList.add("modal-open");
  document.querySelector(".viewer-close").focus({ preventScroll: true });
  document.querySelector(".document-stage").scrollTop = 0;
  try {
    const { createPdfViewer } = await import("/pdf-viewer.js");
    if (generation !== viewerGeneration) return;
    const controller = await createPdfViewer({
      root: document.querySelector(".pdf-viewer"), resourceId: item.id, initialMetadata: metadata,
      onAccessLost(message) { closeModal(); showToast(message || "Your material access has ended."); },
    });
    if (generation !== viewerGeneration) controller.dispose();
    else pdfViewer = controller;
  } catch (error) {
    if (generation === viewerGeneration) {
      closeModal();
      showToast(error.message);
    }
  }
}

function openModal(content, { labelledBy = "" } = {}) {
  viewerGeneration++;
  pendingMaterialDisclaimer = null;
  modalReturnFocus = document.activeElement;
  modalRoot.innerHTML = `<div class="modal-backdrop" role="dialog" aria-modal="true"${labelledBy ? ` aria-labelledby="${escapeHtml(labelledBy)}"` : ""}><div class="modal">${content}</div></div>`;
  prepareForms(modalRoot);
  document.body.classList.add("modal-open");
  modalRoot.querySelector("button, a, input")?.focus();
}

function closeModal() {
  viewerGeneration++;
  pendingMaterialDisclaimer = null;
  pdfViewer?.dispose();
  pdfViewer = null;
  modalRoot.innerHTML = "";
  document.body.classList.remove("modal-open");
  if (modalReturnFocus?.isConnected) modalReturnFocus.focus();
}

function showToast(message) {
  const region = document.querySelector("#toast-region");
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  region.appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

document.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) {
    if (!event.target.closest(".nav-item")) {
      document.querySelectorAll(".dropdown").forEach((dropdown) => (dropdown.hidden = true));
    }
    return;
  }
  const action = target.dataset.action;
  if (action === "request-deactivate-account") openAccountClosure("deactivate");
  if (action === "request-delete-account") openAccountClosure("delete");
  if (["confirm-account-closure", "retry-account-closure"].includes(action)) await submitAccountClosure(target.dataset.kind);
  if (action === "reactivate-account") await reactivateAccount();
  if (action === "request-permanent-customer-delete") openPermanentCustomerDeletion(target.dataset.customer);
  if (action === "confirm-permanent-customer-delete") await permanentlyDeleteCustomer(target.dataset.customer);
  if (action === "resend-verification") await resendVerification();
  if (["preview-email-template", "test-email-template", "restore-email-template"].includes(action)) {
    await editEmailTemplate(action === "preview-email-template" ? "preview" :
      action === "test-email-template" ? "test" : "restore", target.closest("form"));
  }
  if (action === "admin-material-tab") changeOwnerMaterialsTab(target.dataset.tab);
  if (action === "admin-pricing-tab") selectAdminPricingTab(target.dataset.tab);
  if (action === "admin-maintenance-tab") selectMaintenanceTab(target.dataset.tab);
  if (action === "commission-tab") {
    if (["reports", "teachers", "packages", "sales"].includes(target.dataset.tab)) {
      state.commissionTab = target.dataset.tab;
      render({ preserveScroll: true });
    }
  }
  if (action === "add-commission-package") openCommissionPackageEditor();
  if (action === "edit-commission-package") openCommissionPackageEditor(target.dataset.package);
  if (action === "record-commission-sale") openCommissionSaleForm();
  if (action === "edit-preparation-fee") {
    const teacher = state.adminData.commissions.teachers.find((item) => item.tutorId === target.dataset.tutor);
    if (teacher) openModal(`<div class="modal-header"><h2>Agreed preparation fee</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
      <p>${escapeHtml(teacher.code)} — ${escapeHtml(teacher.name)}. This records the agreed fee only, separately from sales commission.</p>
      <form id="commission-fee-form" data-tutor="${escapeHtml(teacher.tutorId)}"><div class="field"><label for="teacher-preparation-fee">Preparation fee (RM)</label><input class="input" id="teacher-preparation-fee" name="preparationFee" type="number" min="0" max="9999999.99" step="0.01" value="${(teacher.preparationFee / 100).toFixed(2)}" required /></div><button class="button" type="submit">Save fee</button></form>`);
  }
  if (action === "void-commission-sale") {
    const sale = state.adminData.commissions.recentSales.find((item) => item.id === target.dataset.sale);
    if (sale && !sale.voidedAt) openModal(`<div class="modal-header"><h2>Void sales entry</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
      <p>${escapeHtml(sale.reference)} — ${escapeHtml(sale.packageName)}. This excludes the entry from reports but keeps its audit record. It does not issue a refund.</p>
      <form id="commission-void-form" data-sale="${escapeHtml(sale.id)}"><div class="field"><label for="commission-void-reason">Reason for voiding</label><textarea class="textarea" id="commission-void-reason" name="reason" maxlength="300" required></textarea></div><button class="button" type="submit">Void entry</button></form>`);
  }
  if (action === "view-tuition-profiles") {
    document.querySelector(".tuition-profiles")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  if (action === "format-tuition-text") openTuitionFormattingEditor();
  if (action === "edit-tuition-profile") openTutorEditor(target.dataset.tutor, { publicOnly: true });
  if (action === "reset-tuition-formatting") {
    state.tuitionFormattingDraft = {};
    document.querySelector("#tuition-format-controls").innerHTML = renderTuitionFormatControls();
    document.querySelector("#tuition-format-preview").innerHTML = renderTuitionFormatPreview();
    showToast("Defaults restored in the preview. Save formatting to apply them.");
  }
  if (action === "toggle-menu") {
    const nav = document.querySelector(".main-nav");
    nav.classList.toggle("open");
    target.setAttribute("aria-expanded", String(nav.classList.contains("open")));
  }
  if (action === "dropdown") {
    const dropdown = target.nextElementSibling;
    const opening = dropdown.hidden;
    document.querySelectorAll(".dropdown").forEach((item) => (item.hidden = true));
    dropdown.hidden = !opening;
    target.setAttribute("aria-expanded", String(opening));
  }
  if (action === "clear-filters") {
    state.filters = { query: "", stage: "", year: "", subject: "" };
    syncMaterialFilters();
    render({ preserveScroll: true });
  }
  if (action === "clear-admin-material-filters" && state.user?.role === "admin") {
    state.adminMaterialFilters = { query: "", stage: "", year: "", subject: "" };
    render({ preserveScroll: true });
  }
  if (action === "billing") {
    state.billing = target.dataset.billing;
    render();
  }
  if (action === "select-plan") {
    if (!state.subscriptionsEnabled) { go("pricing"); return; }
    if (state.user?.role === "customer") {
      await refreshPlanStatus();
      if (!state.subscriptionsEnabled || !state.plansReady || subscriptionBlocksCheckout() || state.checkout) {
        go("pricing");
        return;
      }
    }
    const plan = target.dataset.plan;
    state.billing = target.dataset.billing || state.billing;
    localStorage.setItem("igcse-pending-plan", plan);
    localStorage.setItem("igcse-pending-billing", state.billing);
    go(`checkout?plan=${plan}&billing=${state.billing}`);
  }
  if (action === "buy-chapters") await startChapterCheckout();
  if (action === "add-to-cart") {
    if (addMaterialToCart(target.dataset.resource)) {
      if (target.closest(".modal")) closeModal();
      render({ preserveScroll: true });
      document.querySelector(`[data-cart-material="${Number(target.dataset.resource)}"]`)?.focus();
    }
  }
  if (action === "remove-cart-item" && !state.chapterLoading && !state.chapters.pending) {
    const id = Number(target.dataset.resource);
    state.chapterSelected = state.chapterSelected.filter((value) => value !== id);
    delete state.cartQuotes[id];
    saveMaterialCart();
    render({ preserveScroll: true });
    document.querySelector("#cart-title")?.focus({ preventScroll: true });
    showToast("Removed from cart.");
  }
  if (action === "accept-cart-prices") acceptCartPrices();
  if (action === "refresh-cart" && !state.chapterLoading) await refreshCartReview();
  if (action === "resume-chapter-checkout") await startChapterCheckout(true);
  if (action === "refresh-chapters") {
    try { await refreshChapters(); } catch (error) { showToast(error.message); }
  }
  if (action === "clear-chapter-selection" && !state.chapterLoading && !state.chapters.pending) {
    state.chapterSelected = [];
    state.cartQuotes = {};
    saveMaterialCart();
    render({ preserveScroll: true });
  }
  if (action === "cancel-chapter-checkout" && state.user?.role === "customer" && !state.chapterLoading) {
    const userId = state.user.id;
    state.chapterLoading = true;
    render({ preserveScroll: true });
    try {
      await api("/api/payments/chapters/cancel", { method: "POST", body: "{}" });
      if (state.user?.id === userId) showToast("Chapter checkout cancelled.");
    } catch (error) { showToast(error.message); }
    finally {
      if (state.user?.id === userId) {
        state.chapterLoading = false;
        await refreshChapters().catch((error) => showToast(error.message));
      }
    }
  }
  if (action === "preview-resource") openResourceModal(target.dataset.resource);
  if (action === "open-viewer") {
    closeModal();
    await openViewer(target.dataset.resource);
  }
  if (action === "accept-material-disclaimer") {
    const pending = pendingMaterialDisclaimer;
    if (!pending || state.user?.role !== "customer" || state.user.id !== pending.userId ||
        Number(target.dataset.resource) !== pending.resourceId) return;
    closeModal();
    // Recheck access with the server; acceptance is only for this opening.
    await openViewer(pending.resourceId, { licenseAccepted: true });
  }
  if (action === "remove-profile-photo") {
    await saveCustomerPhoto(target.closest("form"), { remove: true });
  }
  if (action === "close-modal") closeModal();
  if (action === "print-document") {
    window.print();
  }
  if (action === "print-invoice") window.print();
  if (action === "refresh-invoices") await loadInvoices(true);
  if (action === "show-invoices") document.querySelector("#invoice-history")?.scrollIntoView({ block: "start", behavior: "smooth" });
  if (action === "account-menu") {
    openModal(`
      <div class="modal-header"><h2>Your account</h2><button class="icon-button" data-action="close-modal" aria-label="Close account menu">×</button></div>
      <p><strong>${escapeHtml(state.user.name)}</strong><br />${escapeHtml(state.user.email)}</p>
      <div class="hero-actions"><a class="button" href="${state.user.role === "admin" ? "#/admin" : state.user.role === "tutor" ? "#/tutor-dashboard" : "#/library"}" data-action="close-modal">${state.user.role === "admin" ? "Admin Dashboard" : state.user.role === "tutor" ? "Tutor dashboard" : "My Library"}</a><a class="button secondary" href="#/profile" data-action="close-modal">Profile</a>${state.user.hasPassword !== false ? '<a class="button secondary" href="#/change-password" data-action="close-modal">Change password</a>' : ""}<button class="button secondary" data-action="signout">Sign out</button></div>
    `);
  }
  if (action === "signout") {
    try {
      await api("/api/auth/logout", { method: "POST" });
      state.user = null;
      state.accountLifecycleNotice = null;
      state.accountLifecycleError = "";
      state.chapterSelected = [];
      state.cartQuotes = {};
      state.chapterLoading = false;
      state.subscription = null;
      resetPlanStatus();
      resetInvoices();
      state.adminData = null;
      state.materialSubjectDrafts = {};
      state.materialPublicationDraft = null;
      state.maintenanceDirty = false;
      state.maintenanceDraft = null;
      state.emailTemplateDraft = null;
      state.emailTemplateDefaults = null;
      state.emailTemplateTest = null;
      state.emailTemplateMode = "verification";
      state.emailTemplateFeedback = "";
      state.emailTemplateError = "";
      state.verificationMessage = "";
      state.verificationError = "";
      state.verificationComplete = false;
      state.websitePageDrafts = {};
      state.staffData = null;
      state.homepageDraft = null;
      state.tutorRequestDraft = null;
      restoreMaterialCart();
      closeModal();
      go("home");
      showToast("Signed out.");
    } catch (error) {
      showToast(error.message);
    }
  }
  if (action === "password-reset") {
    clearPasswordRecovery();
    go("forgot-password");
  }
  if (action === "payment-details") {
    try {
      const result = await api("/api/billing/create-portal-session", {
        method: "POST",
        body: JSON.stringify({}),
      });
      location.href = result.url;
    } catch (error) {
      showToast(error.message);
    }
  }
  if (action === "refresh-plans") await refreshPlanStatus();
  if (action === "resume-checkout") {
    try {
      target.disabled = true;
      await refreshPlanStatus();
      if (!state.subscriptionsEnabled || !state.checkout || subscriptionBlocksCheckout() || !state.plansReady) return;
      const result = await api("/api/payments/create-checkout-session", {
        method: "POST", body: JSON.stringify({ planId: state.checkout.planId, billing: state.checkout.billing }),
      });
      location.href = result.url;
    } catch (error) {
      showToast(error.message);
      await refreshPlanStatus();
    }
  }
  if (action === "cancel-checkout") {
    try {
      target.disabled = true;
      await api("/api/payments/cancel-checkout-session", { method: "POST", body: "{}" });
      await refreshPlanStatus();
      showToast("Checkout cancelled. You can choose another plan.");
    } catch (error) {
      showToast(error.message);
      await refreshPlanStatus();
    }
  }
  if (action === "cancel-subscription") {
    openModal(`
      <div class="modal-header"><h2>Cancel future billing?</h2><button class="icon-button" data-action="close-modal">×</button></div>
      <p>Your plan will remain active until ${formatDate(state.subscription?.currentPeriodEnd)}. No further payment will be taken.</p>
      <div class="hero-actions"><button class="button danger" data-action="confirm-cancel">Cancel renewal</button><button class="button secondary" data-action="close-modal">Keep subscription</button></div>
    `);
  }
  if (action === "confirm-cancel") {
    try {
      const result = await api("/api/account/cancel", {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.subscription = result.subscription;
      closeModal();
      render();
      showToast("Future billing cancelled. Access remains active until the paid period ends.");
    } catch (error) {
      showToast(error.message);
    }
  }
  if (action === "admin-section") {
    if (!["overview", "profile", "pages", "applications", "tutors", "plans", "materials", "customers", "enquiries", "commissions"].includes(target.dataset.section)) return;
    state.adminSection = target.dataset.section;
    if (state.adminSection === "materials") state.adminMaterialsTab = "learning";
    if (state.adminSection === "plans") state.adminPricingTab = "subscription";
    if (state.adminSection === "pages" && state.adminWebsitePage === "maintenance") state.adminMaintenanceTab = "page";
    render();
  }
  if (action === "website-page" && state.user?.role === "admin" &&
      Object.hasOwn(websitePageLabels, target.dataset.page)) {
    state.adminSection = "pages";
    state.adminWebsitePage = target.dataset.page;
    if (target.dataset.page === "maintenance") state.adminMaintenanceTab = "page";
    render({ preserveScroll: true });
  }
  if (["add-page-block", "remove-page-block"].includes(action) && state.user?.role === "admin") {
    const form = document.querySelector("#admin-website-page-form");
    if (!form) return;
    const draft = captureWebsitePageForm(form);
    const index = Number(target.dataset.index);
    if (action === "add-page-block" && draft.sections.length < 20) draft.sections.push({ heading: "", body: "" });
    if (action === "remove-page-block" && Number.isInteger(index) && index >= 0 && index < draft.sections.length) {
      draft.sections.splice(index, 1);
    }
    render({ preserveScroll: true });
    const focusIndex = action === "add-page-block" ? draft.sections.length - 1 : Math.min(index, draft.sections.length - 1);
    (document.querySelector(`#website-section-${focusIndex}-heading`) ||
      document.querySelector('[data-action="add-page-block"]'))?.focus();
  }
  if (action === "discard-page-draft" && state.user?.role === "admin") {
    delete state.websitePageDrafts[state.adminWebsitePage];
    render({ preserveScroll: true });
    document.querySelector("#website-title")?.focus();
  }
  if (action === "refresh-admin") {
    resetCommissionReport();
    state.adminData = null;
    await Promise.all([loadAdminData(true), loadCatalog()]);
    showToast("Staging data refreshed.");
  }
  if (action === "add-plan") openPlanEditor();
  if (action === "edit-plan") openPlanEditor(target.dataset.plan);
  if (action === "edit-chapter-price") openChapterPriceEditor(target.dataset.resource);
  if (action === "add-material") openMaterialEditor();
  if (action === "edit-material") openMaterialEditor(target.dataset.resource);
  if (action === "toggle-material-publication") await changeMaterialPublication(target);
  if (action === "save-material-publication") await saveOwnerPublication();
  if (action === "discard-material-publication" && state.user?.role === "admin" && !ownerPublicationDraft().saving) {
    state.materialPublicationDraft = null;
    render({ preserveScroll: true });
  }
  if (action === "remove-material-group-subject") removeMaterialSubjectFromGroup(target.dataset.year, Number(target.dataset.index));
  if (action === "save-material-subject-group") await saveMaterialSubjectGroup(target.dataset.year);
  if (action === "discard-material-subject-group" && state.user?.role === "admin" &&
      !state.materialSubjectDrafts[target.dataset.year]?.saving) {
    delete state.materialSubjectDrafts[target.dataset.year];
    render({ preserveScroll: true });
  }
  if (action === "remove-material-pdf") openPdfRemovalConfirmation(target.dataset.resource);
  if (action === "remove-chapter-pdf" && state.user?.role === "admin") openPdfRemovalConfirmation(target.dataset.resource, { chapter: true });
  if (action === "confirm-remove-material-pdf") await removeUploadedPdf(target);
  if (action === "edit-access") openAccessEditor(target.dataset.customer);
  if (action === "add-subject") openSubjectEditor();
  if (action === "edit-subject") openSubjectEditor(target.dataset.subject);
  if (action === "toggle-subject" || action === "move-subject") await changeSubjectDisplay(target);
  if (action === "add-tutor") openTutorEditor();
  if (action === "view-enquiry") openEnquirySubmission(target.dataset.enquiry);
  if (action === "quick-enquiry-reply" && state.user?.role === "admin") {
    const form = document.querySelector("#enquiry-reply-form");
    if (!form) return;
    form.hidden = false;
    target.setAttribute("aria-expanded", "true");
    form.elements.namedItem("message")?.focus();
  }
  if (action === "new-enquiry-reply" && state.user?.role === "admin") {
    const form = target.closest("form");
    if (!form || form.dataset.sending === "true") return;
    delete form.replyPayload;
    for (const name of ["subject", "message"]) form.elements.namedItem(name).readOnly = false;
    form.elements.namedItem("message").value = "";
    form.querySelector("#enquiry-reply-error").hidden = true;
    form.querySelector("#enquiry-reply-status").hidden = true;
    const button = form.querySelector('button[type="submit"]');
    button.hidden = false;
    button.textContent = "Send email";
    button.disabled = state.adminData?.enquiryEmailConfigured === false;
    target.hidden = true;
    form.elements.namedItem("message")?.focus();
  }
  if (action === "review-application") openApplicationReview(target.dataset.tutor);
  if (action === "decide-application" || action === "retry-application-emails") {
    target.disabled = true;
    try {
      await api(`/api/admin/tutors/${encodeURIComponent(target.dataset.tutor)}/${action === "decide-application" ? "application" : "retry-emails"}`, {
        method: action === "decide-application" ? "PUT" : "POST",
        body: JSON.stringify(action === "decide-application" ? { status: target.dataset.status } : {}),
      });
      await loadAdminData(true);
      closeModal();
      if (action === "retry-application-emails") {
        openApplicationReview(target.dataset.tutor);
        showToast("Email status updated. Check the application for the result.");
      } else showToast(target.dataset.status === "approved" ? "Application approved. Create a login in Tutors if needed." : "Application declined.");
    } catch (error) { showToast(error.message); }
    finally { target.disabled = false; }
  }
  if (action === "create-tutor-login") {
    const tutor = state.adminData.tutors.find((item) => item.id === target.dataset.tutor);
    if (!tutor) return;
    openModal(`<div class="modal-header"><h2>Create tutor login</h2><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
      <p>${escapeHtml(tutor.name)} will be able to upload and publish their own PDFs, but cannot access owner settings, customers or payments.</p>
      <form id="tutor-login-form" data-tutor="${escapeHtml(tutor.id)}"><div class="form-grid">
        <div class="field full"><label for="tutor-login-email">Tutor email</label><input class="input" id="tutor-login-email" name="email" type="email" maxlength="254" value="${escapeHtml(tutor.email || "")}" required /></div>
        <div class="field full"><label for="tutor-login-password">Initial password</label><input class="input" id="tutor-login-password" name="password" type="password" autocomplete="new-password" minlength="15" maxlength="128" required /><small>Use 15–128 characters. Give this to the tutor privately and ask them to change it after signing in.</small></div>
        <button class="button" type="submit">Create tutor login</button>
      </div></form>`);
  }
  if (action === "edit-tutor") openTutorEditor(target.dataset.tutor);
  if (action === "retry-server") location.reload();
});

document.addEventListener("input", (event) => {
  if (formElementId(event.target.form) === "admin-website-page-form" && state.user?.role === "admin") {
    captureWebsitePageForm(event.target.form);
    event.target.form.querySelector(".website-page-save-state").textContent = "Unsaved changes";
    event.target.form.querySelector('[data-action="discard-page-draft"]').disabled = false;
    event.target.form.querySelector("#website-page-error").hidden = true;
  }
  if (formElementId(event.target.form) === "admin-plan-form" && event.target.name === "monthly") {
    const output = event.target.form.querySelector("#plan-annual");
    try {
      output.value = event.target.value.trim() ? window.SiteValidation.annualPrice(Number(event.target.value), state.adminData.annualDiscountPercent ?? 10).toFixed(2) : "";
    } catch { output.value = ""; }
  }
  if (formElementId(event.target.form) === "commission-report-form") {
    captureCommissionFilters(event.target.form);
  }
  if (formElementId(event.target.form) === "tutor-request-form") {
    state.tutorRequestDraft = Object.fromEntries(new FormData(event.target.form).entries());
  }
  if (formElementId(event.target.form) === "admin-homepage-form") {
    state.homepageDraft = {
      ...(state.homepageDraft || state.adminData.homepage),
      [event.target.name]: event.target.value,
    };
  }
  if (event.target.matches("[data-filter='query']")) {
    state.filters.query = event.target.value;
    syncMaterialFilters();
    render({ preserveScroll: true });
    requestAnimationFrame(() => {
      const input = document.querySelector("[data-filter='query']");
      input?.focus();
      input?.setSelectionRange(state.filters.query.length, state.filters.query.length);
    });
  }
  if (event.target.matches("[data-admin-material-filter='query']") && state.user?.role === "admin") {
    state.adminMaterialFilters.query = event.target.value.slice(0, 200);
    render({ preserveScroll: true });
    requestAnimationFrame(() => {
      const input = document.querySelector("[data-admin-material-filter='query']");
      input?.focus();
      input?.setSelectionRange(state.adminMaterialFilters.query.length, state.adminMaterialFilters.query.length);
    });
  }
});

document.addEventListener("change", async (event) => {
  if (formElementId(event.target.form) === "admin-email-template-form" &&
      event.target.name === "previewMode" && state.user?.role === "admin") {
    state.emailTemplateMode = event.target.value === "google-welcome" ? "google-welcome" : "verification";
  }
  if (formElementId(event.target.form) === "admin-maintenance-form") {
    rememberMaintenanceForm(event.target.form);
    if (event.target.name === "timerEnabled") {
      event.target.form.querySelector("#maintenance-timer-fields").disabled = !event.target.checked;
    }
  }
  if (event.target.form?.id === "commission-report-form") {
    captureCommissionFilters(event.target.form);
    if (event.target.name === "mode") render({ preserveScroll: true });
  }
  if (event.target.form?.id === "commission-package-form" && event.target.name === "teacherIds") {
    const rate = event.target.form.querySelector(`[name="rate-${event.target.value}"]`);
    rate.disabled = !event.target.checked;
    rate.required = event.target.checked;
  }
  if (event.target.form?.id === "tutor-request-form") {
    if (event.target.name === "subject") updateRequestTutorChoice(event.target.form);
    state.tutorRequestDraft = Object.fromEntries(new FormData(event.target.form).entries());
  }
  if (event.target.matches("[data-tuition-format-control]")) {
    captureTuitionFormat(event.target.form);
    document.querySelector("#tuition-format-preview").innerHTML = renderTuitionFormatPreview();
  }
  if (event.target.matches("[data-tuition-format-field]")) {
    captureTuitionFormat(event.target.form);
    state.tuitionFormattingField = event.target.value;
    document.querySelector("#tuition-format-controls").innerHTML = renderTuitionFormatControls();
    document.querySelector("#tuition-format-preview").innerHTML = renderTuitionFormatPreview();
  }
  if (event.target.matches("[data-filter]")) {
    const key = event.target.dataset.filter;
    state.filters[key] = event.target.value;
    if (key === "stage" && window.SiteValidation && state.filters.year &&
        !window.SiteValidation.materialYears(state.filters.stage).includes(state.filters.year)) {
      state.filters.year = "";
    }
    if (["stage", "year"].includes(key) && materialSubjects && state.filters.subject &&
        !materialSubjectNames().some((subject) => subject.value === state.filters.subject)) {
      state.filters.subject = "";
    }
    syncMaterialFilters();
    render({ preserveScroll: true });
    document.querySelector(`[data-filter="${key}"]`)?.focus();
  }
  if (event.target.matches("[data-admin-material-filter]") && state.user?.role === "admin") {
    const key = event.target.dataset.adminMaterialFilter;
    if (["stage", "year", "subject"].includes(key)) {
      state.adminMaterialFilters[key] = event.target.value;
      if (key === "stage" && state.adminMaterialFilters.year &&
          !window.SiteValidation.materialYears(state.adminMaterialFilters.stage).includes(state.adminMaterialFilters.year)) {
        state.adminMaterialFilters.year = "";
      }
      render({ preserveScroll: true });
      document.querySelector(`[data-admin-material-filter="${key}"]`)?.focus();
    }
  }
  if (event.target.matches("[data-enquiry-status]")) {
    try {
      await api(`/api/admin/enquiries/${encodeURIComponent(event.target.dataset.enquiryStatus)}`, {
        method: "PUT",
        body: JSON.stringify({ status: event.target.value }),
      });
      await loadAdminData(true);
      showToast("Enquiry status saved.");
    } catch (error) {
      showToast(error.message);
      await loadAdminData(true);
    }
  }
});

function fileToDataUrl(file, errorMessage = "The PDF could not be read.") {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(errorMessage));
    reader.readAsDataURL(file);
  });
}

document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formId = formElementId(event.target);
  if (formId === "forgot-password-form") {
    await requestPasswordReset(event.target);
    return;
  }
  if (formId === "reset-password-form") {
    await resetForgottenPassword(event.target);
    return;
  }
  if (formId === "admin-email-template-form") {
    await editEmailTemplate("save", event.target);
    return;
  }
  if (formId === "email-verification-form") {
    await verifyEmail(event.target);
    return;
  }
  if (formId === "enquiry-reply-form") {
    await sendEnquiryReply(event.target);
    return;
  }
  const submitButton = event.target.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    if (event.target.matches?.("[data-material-subject-add]")) {
      const form = new FormData(event.target);
      addMaterialSubjectToGroup(event.target.dataset.year, form.get("name"), form.get("code"));
      return;
    }
    if (window.SiteValidation) {
      clearFormErrors(event.target);
      validateForm(event.target);
    }
    if (formId === "commission-report-form") {
      await generateCommissionReport(event.target);
    }
    if (["commission-package-form", "commission-sale-form", "commission-fee-form", "commission-void-form"].includes(formId)) {
      const data = new FormData(event.target);
      const ownerId = state.user?.id;
      if (state.user?.role !== "admin") throw new Error("Admin sign-in is required.");
      let route, method = "POST", body;
      if (formId === "commission-package-form") {
        const contributors = data.getAll("teacherIds").map((tutorId) => ({ tutorId, rate: Number(data.get(`rate-${tutorId}`)) }));
        if (!contributors.length) throw new Error("Assign at least one teacher to this package.");
        if (contributors.reduce((sum, entry) => sum + entry.rate, 0) > 100) throw new Error("Combined teacher commission rates cannot exceed 100%.");
        const id = event.target.dataset.package;
        route = `/api/admin/commissions/packages${id ? `/${encodeURIComponent(id)}` : ""}`;
        method = id ? "PUT" : "POST";
        body = { name: data.get("name"), subject: data.get("subject"), unitPrice: Number(data.get("unitPrice")), active: data.has("active"), contributors };
      } else if (formId === "commission-sale-form") {
        event.target.dataset.requestId ||= crypto.randomUUID();
        route = "/api/admin/commissions/sales";
        body = { ...Object.fromEntries(data.entries()), units: Number(data.get("units")), requestId: event.target.dataset.requestId };
      } else if (formId === "commission-fee-form") {
        route = `/api/admin/commissions/teachers/${encodeURIComponent(event.target.dataset.tutor)}`;
        method = "PUT";
        body = { preparationFee: Number(data.get("preparationFee")) };
      } else {
        route = `/api/admin/commissions/sales/${encodeURIComponent(event.target.dataset.sale)}/void`;
        body = { reason: data.get("reason") };
      }
      await api(route, { method, body: JSON.stringify(body) });
      if (state.user?.id !== ownerId || state.user?.role !== "admin") return;
      closeModal();
      resetCommissionReport();
      await loadAdminData(true);
      showToast(formId === "commission-sale-form" ? "Sale and commissions recorded." :
        formId === "commission-package-form" ? "Commission package saved." :
          formId === "commission-fee-form" ? "Preparation fee saved." : "Sales entry voided. Audit record kept.");
    }
    if (formId === "tutor-application-form") {
      const form = new FormData(event.target);
      const errorMessage = event.target.querySelector("#application-error");
      const progress = event.target.querySelector("#application-progress");
      errorMessage.hidden = true;
      const selectedSubjects = form.getAll("subjects");
      const yearGroups = form.getAll("yearGroups");
      const { values: details, errors } = window.TutorApplicationValidation.validateApplicationFields({
        name: form.get("name"), email: form.get("email"), mobileNumber: form.get("mobileNumber"),
        qualifications: form.get("qualifications"), experience: form.get("experience"),
        subjects: selectedSubjects, yearGroups, consent: form.get("consent") === "on",
      });
      if (errors.length) throw Object.assign(new Error(errors[0].message), { field: errors[0].field });
      const photo = form.get("profilePhoto");
      const resume = form.get("resume");
      const hasPhoto = Boolean(photo?.name || photo?.size);
      if (hasPhoto && (!photo.size || photo.size > 2 * 1024 * 1024 || !/\.(jpe?g|png)$/i.test(photo.name))) {
        throw Object.assign(new Error("Choose a JPG or PNG profile photo up to 2 MB."), { field: "profilePhoto" });
      }
      if (!resume?.size || resume.size > 5 * 1024 * 1024 || !/\.(pdf|docx?)$/i.test(resume.name)) {
        throw Object.assign(new Error("Choose a PDF, DOC or DOCX CV up to 5 MB."), { field: "resume" });
      }
      event.target.dataset.requestId ||= crypto.randomUUID();
      progress.textContent = "Uploading your files and sending your application…";
      submitButton.textContent = "Sending…";
      const result = await api("/api/tutor-applications", {
        method: "POST",
        body: JSON.stringify({
          requestId: event.target.dataset.requestId,
          ...details,
          website: form.get("website"),
          profilePhoto: hasPhoto ? { name: photo.name, data: await fileToDataUrl(photo) } : null,
          resume: { name: resume.name, data: await fileToDataUrl(resume) },
        }),
      });
      event.target.innerHTML = `<div class="application-success" role="status" tabindex="-1">
        <span class="tag">Application received</span><h2>Thank you for applying.</h2>
        <p>${escapeHtml(result.message)}</p>
        <p>${result.confirmationEmail === "sent" ? "Your confirmation email has been passed to our email provider." : "Your email confirmation is queued. Your application is safely saved even if the email takes longer to arrive."}</p>
        <p class="admin-content-note">Application reference: ${escapeHtml(result.applicationId)}</p>
        <a class="button secondary" href="#/home">Back to the library</a>
      </div>`;
      event.target.querySelector(".application-success").focus();
    }
    if (formId === "tutor-login-form") {
      const form = new FormData(event.target);
      await api(`/api/admin/tutors/${encodeURIComponent(event.target.dataset.tutor)}/login`, {
        method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      closeModal();
      await loadAdminData(true);
      showToast("Tutor login created. Share the details privately.");
    }
    if (formId === "profile-photo-form") {
      await saveCustomerPhoto(event.target);
    }
    if (formId === "profile-form") {
      const form = new FormData(event.target);
      event.target.querySelector("#profile-error").hidden = true;
      event.target.querySelector("#profile-success").hidden = true;
      const result = await api("/api/account/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: form.get("name"),
          dateOfBirth: form.get("dateOfBirth"),
          address: form.get("address"),
          mobileNumber: form.get("mobileNumber"),
        }),
      });
      state.user = result.user;
      renderHeader();
      const message = event.target.querySelector("#profile-success");
      message.textContent = "Your profile has been saved.";
      message.hidden = false;
    }
    if (formId === "change-password-form") {
      const errorMessage = event.target.querySelector("#password-error");
      const successMessage = event.target.querySelector("#password-success");
      errorMessage.hidden = true;
      successMessage.hidden = true;
      const form = new FormData(event.target);
      await api("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: form.get("currentPassword"),
          newPassword: form.get("newPassword"),
          confirmPassword: form.get("confirmPassword"),
        }),
      });
      event.target.reset();
      successMessage.textContent = "Your password has been changed. Other devices have been signed out.";
      successMessage.hidden = false;
    }
    if (formId === "auth-form") {
      const form = new FormData(event.target);
      const signup = Boolean(event.target.querySelector('[name="name"]'));
      const result = await api(`/api/auth/${signup ? "signup" : "login"}`, {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
        }),
      });
      if (!["customer", "tutor"].includes(result.user.role)) {
        await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
        throw new Error("Use the Admin Dashboard to sign in as an administrator.");
      }
      completeCustomerSignIn(result);
    }
    if (formId === "admin-auth-form") {
      const form = new FormData(event.target);
      const result = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      if (result.user.role !== "admin") {
        await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
        throw new Error("This account does not have administrator access.");
      }
      resetInvoices();
      resetPlanStatus();
      state.tutorRequestDraft = null;
      state.user = result.user;
      state.subscription = null;
      state.adminData = null;
      state.websitePageDrafts = {};
      state.maintenanceDraft = null;
      state.maintenanceDirty = false;
      state.emailTemplateDraft = null;
      state.emailTemplateDefaults = null;
      state.emailTemplateTest = null;
      state.emailTemplateMode = "verification";
      state.emailTemplateFeedback = "";
      state.emailTemplateError = "";
      state.verificationMessage = "";
      state.verificationError = "";
      state.verificationComplete = false;
      await loadCatalog();
      await loadAdminData(true);
      showToast("Admin Dashboard opened.");
    }
    if (formId === "checkout-form") {
      if (inactiveCustomer()) {
        go("reactivate-account");
        throw new Error("Reactivate your account before making a new purchase.");
      }
      if (emailVerificationRequired()) {
        go("verify-email");
        throw new Error("Verify your email before paying.");
      }
      if (!state.subscriptionsEnabled) throw new Error("New subscriptions are not available. You can buy individual materials instead.");
      const payload = {
        planId: event.target.dataset.plan,
        billing: event.target.dataset.billing,
      };
      if (state.staging.stripeConfigured) {
        const result = await api("/api/payments/create-checkout-session", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        location.href = result.url;
        return;
      }
      if (!state.staging.allowStagingActivation) {
        throw new Error("Stripe test mode is not configured and local staging activation is disabled.");
      }
      const result = await api("/api/staging/activate-subscription", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      state.subscription = result.subscription;
      localStorage.removeItem("igcse-pending-plan");
      localStorage.removeItem("igcse-pending-billing");
      go("success");
    }
    if (formId === "tutor-request-form") {
      const form = new FormData(event.target);
      let result;
      try {
        result = await api("/api/enquiries", {
          method: "POST",
          body: JSON.stringify(Object.fromEntries(form.entries())),
        });
      } catch (error) {
        if (error.field === "tutorId") {
          await loadCatalog();
          updateRequestTutorChoice(event.target);
        }
        throw error;
      }
      state.adminData = null;
      state.tutorRequestDraft = null;
      main.innerHTML = `
        <div class="page-shell"><section class="section"><div class="success-panel">
          <div class="success-icon">✓</div>
          <h1 style="margin-right:auto;margin-left:auto;font-size:3.5rem">Request received.</h1>
          <p style="margin-right:auto;margin-left:auto">Your ${escapeHtml(form.get("subject"))} request${result.enquiry?.tutorName ? ` for ${escapeHtml(result.enquiry.tutorName)}` : ""} is saved. The library will contact you to confirm availability and the next steps.</p>
          <a class="button" href="#/home">Return home</a>
        </div></section></div>
      `;
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (formId === "admin-maintenance-form") {
      const form = event.target;
      const field = (name) => form.elements.namedItem(name);
      const body = {
        enabled: field("enabled").checked, timerEnabled: field("timerEnabled").checked,
        endAction: field("endAction").value, restartTimer: field("restartTimer").checked,
        duration: Object.fromEntries(["months", "days", "hours", "minutes"].map((key) => [key, Number(field(key).value)])),
        content: Object.fromEntries(["status", "headline", "description", "retryLabel", "thanks", "bookTitle", "bookCaption", "footerText"].map((key) => [key, field(key).value])),
      };
      const result = await api("/api/admin/maintenance", { method: "PUT", body: JSON.stringify(body) });
      state.maintenance = result.maintenance;
      state.maintenanceDirty = false;
      state.maintenanceDraft = null;
      await loadAdminData(true);
      showToast(result.maintenance.enabled ? "Maintenance settings saved. Maintenance is on." : "Maintenance settings saved. The website is open.");
    }
    if (formId === "admin-website-page-form") {
      if (state.user?.role !== "admin") throw new Error("Admin sign-in is required.");
      const ownerId = state.user.id;
      const page = event.target.dataset.page;
      const submitted = captureWebsitePageForm(event.target);
      const result = await api(`/api/admin/pages/${encodeURIComponent(page)}`, {
        method: "PUT", body: JSON.stringify(submitted),
      });
      if (state.user?.id !== ownerId || state.user?.role !== "admin") return;
      if (state.websitePageDrafts[page] === submitted) delete state.websitePageDrafts[page];
      websitePages[page] = result.content;
      await Promise.all([loadCatalog(), loadAdminData(true)]);
      showToast(`${websitePageLabels[page]} saved.`);
    }
    if (formId === "admin-homepage-form") {
      const form = new FormData(event.target);
      await api("/api/admin/homepage", {
        method: "PUT",
        body: JSON.stringify(Object.fromEntries(form.entries())),
      });
      state.homepageDraft = null;
      await loadCatalog();
      await loadAdminData(true);
      showToast("Homepage saved.");
    }
    if (formId === "admin-tuition-format-form") {
      captureTuitionFormat(event.target);
      await api("/api/admin/tuition-formatting", {
        method: "PUT", body: JSON.stringify({ formats: state.tuitionFormattingDraft }),
      });
      closeModal();
      state.tuitionFormattingDraft = null;
      await loadCatalog();
      await loadAdminData(true);
      showToast("About the Tutor formatting saved.");
    }
    if (formId === "admin-tutor-form") {
      const form = new FormData(event.target);
      const id = event.target.dataset.tutor;
      const payload = {
        name: form.get("name"),
        role: form.get("role"),
        initials: form.get("initials"),
        subjects: String(form.get("subjects") || "").split(",").map((item) => item.trim()).filter(Boolean),
        qualifications: form.get("qualifications"),
        experience: form.get("experience"),
        yearGroups: form.getAll("yearGroups"),
        tuitionPublished: form.has("tuitionPublished"),
      };
      if (event.target.dataset.publicOnly !== "true") {
        Object.assign(payload, {
          email: form.get("email"), dateOfBirth: form.get("dateOfBirth"),
          address: form.get("address"), mobileNumber: form.get("mobileNumber"),
        });
      }
      const photo = form.get("profilePhoto");
      if (photo?.name || photo?.size) {
        if (!photo.size || photo.size > 2 * 1024 * 1024 || !/\.(?:png|jpe?g)$/i.test(photo.name) ||
            (photo.type && !["image/png", "image/jpeg"].includes(photo.type))) {
          throw Object.assign(new Error("Choose a JPG or PNG photo up to 2 MB."), { field: "profilePhoto" });
        }
        payload.profilePhoto = { name: photo.name, data: await fileToDataUrl(photo) };
      }
      await api(id ? `/api/admin/tutors/${encodeURIComponent(id)}` : "/api/admin/tutors", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      closeModal();
      await loadCatalog();
      await loadAdminData(true);
      showToast(event.target.dataset.publicOnly === "true" ? "Public tutor profile saved." : "Tutor details saved.");
    }
    if (formId === "admin-subject-form") {
      const form = new FormData(event.target);
      const id = event.target.dataset.subject;
      await api(id ? `/api/admin/subjects/${encodeURIComponent(id)}` : "/api/admin/subjects", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify({
          name: form.get("name"),
          symbol: form.get("symbol"),
          description: form.get("description"),
          status: form.get("status"),
          published: form.has("published"),
        }),
      });
      closeModal();
      await loadCatalog();
      await loadAdminData(true);
      showToast("Subject saved.");
    }
    if (formId === "admin-plan-form") {
      const form = new FormData(event.target);
      const id = event.target.dataset.plan;
      const payload = {
        id: id || form.get("id"),
        name: form.get("name"),
        years: form.get("years"),
        monthly: Number(form.get("monthly")),
        features: String(form.get("features") || "").split("\n").map((item) => item.trim()).filter(Boolean),
        featured: form.has("featured"),
        published: form.has("published"),
      };
      await api(id ? `/api/admin/plans/${encodeURIComponent(id)}` : "/api/admin/plans", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      closeModal();
      await Promise.all([loadAdminData(true), loadCatalog()]);
      showToast("Plan saved.");
    }
    if (formId === "admin-subscription-sales-form") {
      const ownerId = state.user?.id;
      if (state.user?.role !== "admin") throw new Error("Admin sign-in is required.");
      const form = new FormData(event.target);
      await api("/api/admin/subscription-sales", {
        method: "PUT", body: JSON.stringify({ enabled: form.has("enabled") }),
      });
      if (state.user?.id !== ownerId || state.user?.role !== "admin") return;
      await Promise.all([loadAdminData(true), loadCatalog()]);
      render({ preserveScroll: true });
      showToast(state.subscriptionsEnabled ? "Subscriptions enabled. Customers can now choose a plan." : "Individual purchases only. New subscription offers are hidden.");
    }
    if (formId === "admin-annual-discount-form") {
      const ownerId = state.user?.id;
      if (state.user?.role !== "admin") throw new Error("Admin sign-in is required.");
      const form = new FormData(event.target);
      await api("/api/admin/annual-discount", {
        method: "PUT", body: JSON.stringify({ percent: Number(form.get("percent")) }),
      });
      if (state.user?.id !== ownerId || state.user?.role !== "admin") return;
      await Promise.all([loadAdminData(true), loadCatalog()]);
      render({ preserveScroll: true });
      showToast("Annual discount saved. Annual prices and savings text updated.");
    }
    if (formId === "admin-chapter-price-form") {
      if (state.user?.role !== "admin") throw new Error("Admin sign-in is required.");
      const userId = state.user.id;
      const form = new FormData(event.target);
      const file = form.get("file");
      const payload = { enabled: form.has("enabled"), price: Number(form.get("price")) };
      if (file?.name || file?.size) {
        if (!file.size) throw new Error("Choose a valid, non-empty PDF file.");
        if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) throw new Error("Upload a PDF file.");
        if (file.size > 8 * 1024 * 1024) throw new Error("The PDF must be 8 MB or smaller.");
        payload.fileName = file.name;
        payload.fileData = `data:application/pdf;base64,${(await fileToDataUrl(file)).split(",")[1]}`;
      }
      if (state.user?.id !== userId || state.user?.role !== "admin") return;
      await api(`/api/admin/chapters/${Number(event.target.dataset.resource)}`, {
        method: "PUT", body: JSON.stringify(payload),
      });
      if (state.user?.id !== userId) return;
      closeModal();
      await Promise.all([loadAdminData(true), loadCatalog()]);
      render({ preserveScroll: true });
      showToast("Chapter settings saved.");
    }
    if (formId === "admin-material-form") {
      const form = new FormData(event.target);
      const id = event.target.dataset.resource;
      const file = form.get("file");
      const payload = {
        title: form.get("title"),
        stage: form.get("stage"),
        year: form.get("year"),
        subject: form.get("subject"),
        type: form.get("type"),
        topic: form.get("topic"),
        description: form.get("description"),
        answers: form.has("answers"),
        published: form.has("published"),
      };
      if (file?.name || file?.size) {
        if (!file.size) throw Object.assign(new Error("Choose a valid, non-empty PDF file."), { field: "file" });
        if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) throw Object.assign(new Error("Upload a PDF file."), { field: "file" });
        if (file.size > 8 * 1024 * 1024) throw Object.assign(new Error("The PDF must be 8 MB or smaller."), { field: "file" });
        payload.fileName = file.name;
        payload.fileData = await fileToDataUrl(file);
      }
      const base = state.user.role === "tutor" ? "/api/staff/materials" : "/api/admin/materials";
      await api(id ? `${base}/${id}` : base, {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      closeModal();
      await Promise.all([state.user.role === "tutor" ? loadStaffData() : loadAdminData(true), loadCatalog()]);
      showToast("Material saved.");
    }
    if (formId === "admin-access-form") {
      const form = new FormData(event.target);
      await api(
        `/api/admin/customers/${encodeURIComponent(event.target.dataset.customer)}/subscription`,
        {
          method: "PUT",
          body: JSON.stringify({
            planId: form.get("planId"),
            billing: form.get("billing"),
            status: form.get("status"),
          }),
        },
      );
      closeModal();
      await loadAdminData(true);
      showToast("Customer access saved.");
    }
  } catch (error) {
    if (error.code === "EMAIL_VERIFICATION_REQUIRED") {
      go("verify-email");
      showToast(error.message);
      return;
    }
    if (formId === "tutor-application-form") {
      const message = event.target.querySelector("#application-error");
      message.textContent = error.message;
      message.hidden = false;
      event.target.querySelector("#application-progress").textContent = "Check the details above and send your application again.";
      submitButton.textContent = "Send application";
      const fields = ["name", "email", "mobileNumber", "qualifications", "experience", "subjects", "yearGroups", "consent", "profilePhoto", "resume"];
      if (fields.includes(error.field)) {
        const field = event.target.querySelector(`[name="${error.field}"]`);
        field?.setAttribute("aria-invalid", "true");
        field?.setAttribute("aria-describedby", `${field.getAttribute("aria-describedby") || ""} application-error`.trim());
        field?.focus();
      }
      (event.target.querySelector(`[name="${fields.includes(error.field) ? error.field : "name"}"]`) || message).scrollIntoView?.({ block: "center", behavior: "smooth" });
    } else if (formId === "admin-website-page-form") {
      const message = event.target.querySelector("#website-page-error");
      message.hidden = false;
      message.textContent = error.message;
      if (error.field) event.target.elements.namedItem(error.field)?.focus();
    } else if (formId === "admin-maintenance-form") {
      const message = event.target.querySelector("#maintenance-save-error");
      message.hidden = false;
      message.textContent = error.message;
      if (error.field) event.target.elements.namedItem(error.field)?.focus();
    } else if (formId === "profile-form") {
      const message = event.target.querySelector("#profile-error");
      message.textContent = error.message;
      message.hidden = false;
      if (window.SiteValidation && error.field) showFormError(event.target, error);
    } else if (formId === "change-password-form") {
      if (error.status === 401) {
        const ownerAccount = state.user?.role === "admin";
        state.user = null;
        state.subscription = null;
        state.adminData = null;
        state.homepageDraft = null;
        go(ownerAccount ? "admin" : "signin");
        showToast("Please sign in again before changing your password.");
      } else {
        const errorMessage = event.target.querySelector("#password-error");
        errorMessage.textContent = error.message;
        errorMessage.hidden = false;
        if (window.SiteValidation && error.field) showFormError(event.target, error);
      }
    } else {
      if (window.SiteValidation && formSchema(event.target)) showFormError(event.target, error);
      else showToast(error.message);
    }
  } finally {
    if (submitButton && document.contains(submitButton)) submitButton.disabled = false;
  }
});

document.addEventListener("input", (event) => {
  const field = event.target;
  const form = field.form;
  if (formElementId(form) === "admin-maintenance-form") rememberMaintenanceForm(form);
  if (formElementId(form) === "admin-email-template-form" && field.name !== "previewMode" &&
      state.user?.role === "admin") {
    captureEmailTemplateForm(form);
    const status = form.querySelector(".email-template-save-state");
    if (status) status.textContent = "Unsaved changes";
    state.emailTemplateFeedback = "";
    state.emailTemplateError = "";
    for (const message of form.querySelectorAll(".email-template-feedback, .email-template-error")) message.hidden = true;
  }
  if (!form || !window.SiteValidation) return;
  const message = form.querySelector(`#${formElementId(form)}-${field.name}-validation-error`);
  if (message) message.remove();
  field.removeAttribute("aria-invalid");
  const descriptions = (field.getAttribute("aria-describedby") || "").split(/\s+/)
    .filter((id) => id && !id.endsWith("-validation-error") && id !== "application-error");
  if (descriptions.length) field.setAttribute("aria-describedby", descriptions.join(" "));
  else field.removeAttribute("aria-describedby");
  for (const oldMessage of form.querySelectorAll("#profile-success, #password-success, #profile-error, #password-error, #application-error")) oldMessage.hidden = true;
});

document.addEventListener("keydown", (event) => {
  if (event.target?.matches?.("[data-action='admin-maintenance-tab']") &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) &&
      state.user?.role === "admin" && state.adminSection === "pages" &&
      state.adminWebsitePage === "maintenance" && getRoute().route === "admin") {
    event.preventDefault();
    const tab = event.key === "Home" ? "page" : event.key === "End" ? "email"
      : event.target.dataset.tab === "page" ? "email" : "page";
    selectMaintenanceTab(tab, { focus: true });
    return;
  }
  if (event.target?.matches?.("[data-action='admin-pricing-tab']") &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) &&
      state.user?.role === "admin" && state.adminSection === "plans") {
    event.preventDefault();
    const tab = event.key === "Home" ? "subscription" : event.key === "End" ? "individual"
      : event.target.dataset.tab === "subscription" ? "individual" : "subscription";
    selectAdminPricingTab(tab, { focus: true });
    return;
  }
  if (event.target?.matches?.("[data-action='website-page']") &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) && state.user?.role === "admin") {
    event.preventDefault();
    const pages = Object.keys(websitePageLabels);
    const current = pages.indexOf(state.adminWebsitePage);
    const next = event.key === "Home" ? 0 : event.key === "End" ? pages.length - 1
      : (current + (event.key === "ArrowRight" ? 1 : -1) + pages.length) % pages.length;
    state.adminSection = "pages";
    state.adminWebsitePage = pages[next];
    if (pages[next] === "maintenance") state.adminMaintenanceTab = "page";
    render({ preserveScroll: true });
    document.querySelector(`#website-tab-${pages[next]}`)?.focus();
  }
  if (event.target?.matches?.("[data-action='admin-material-tab']") &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) &&
      state.user?.role === "admin" && state.adminSection === "materials" && getRoute().route === "admin") {
    event.preventDefault();
    const first = event.key === "Home" || (event.key !== "End" && event.target.dataset.tab === "subjects");
    changeOwnerMaterialsTab(first ? "learning" : "subjects");
    return;
  }
  if (!modalRoot.firstElementChild) return;
  if (event.key === "Escape") closeModal();
  if (event.key !== "Tab") return;
  const focusable = [...modalRoot.querySelectorAll("a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex='0']")];
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
});

window.addEventListener("hashchange", () => {
  closeModal();
  const route = getRoute();
  if (!["forgot-password", "reset-password"].includes(route.route) ||
      (route.route === "forgot-password" && (state.passwordRecovery.token ||
        state.passwordRecovery.complete || state.passwordRecovery.invalidLink))) clearPasswordRecovery();
  if (route.route === "verify-email" && route.params.get("token")) {
    state.verificationComplete = false;
    state.verificationMessage = "";
    state.verificationError = "";
  }
  if (["pricing", "checkout"].includes(getRoute().route)) resetPlanStatus();
  if (getRoute().route === "cart" && state.cartReviewStatus !== "loading") state.cartReviewStatus = "idle";
  render();
});

async function bootstrap() {
  localStorage.removeItem("igcse-user");
  localStorage.removeItem("igcse-subscription");
  if (["/admin", "/admin/"].includes(location.pathname) && !location.hash) location.hash = "#/admin";
  if (["/forgot-password", "/forgot-password/"].includes(location.pathname) && !location.hash) location.hash = "#/forgot-password";
  if (["/reset-password", "/reset-password/"].includes(location.pathname) && !location.hash) location.hash = "#/reset-password";
  try {
    await refreshStagingState();
  } catch (error) {
    main.innerHTML = `<div class="page-shell"><section class="section"><div class="empty-state"><h1 style="margin-right:auto;margin-left:auto;font-size:3rem">Staging server unavailable</h1><p>${escapeHtml(error.message)}</p><button class="button" type="button" data-action="retry-server">Try again</button></div></section></div>`;
    return;
  }
  if (!location.hash) location.hash = "#/home";
  else render();
  setInterval(() => { void checkMaintenance(); }, 10000);
}

bootstrap();
