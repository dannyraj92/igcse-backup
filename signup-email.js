const { validEmail } = require("./application-validation");

const fields = Object.freeze({
  subject: ["the welcome email subject", 160],
  resendSubject: ["the resend email subject", 160],
  greeting: ["a greeting", 200],
  message: ["the welcome message", 3000],
  buttonLabel: ["the verification button text", 60],
  footer: ["the email footer", 1500],
  supportEmail: ["a support email address", 254],
  googleSubject: ["the Google welcome email subject", 160],
  googleMessage: ["the Google welcome message", 3000],
  googleButtonLabel: ["the Google welcome button text", 60],
});
const optionalFields = new Set(["googleSubject", "googleMessage", "googleButtonLabel"]);
const personalised = new Set(["greeting", "message", "footer", "googleMessage"]);
const multiline = new Set(["message", "footer", "googleMessage"]);
const headerControls = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/;
const textControls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029]/;

function invalid(message, field = "") {
  return Object.assign(new Error(message), { statusCode: 400, field });
}

function defaultSignupEmailTemplate() {
  return {
    subject: "Welcome to IGCSE Library — verify your email",
    resendSubject: "Verify your IGCSE Library email address",
    greeting: "Hi {name},",
    message: "Welcome to IGCSE Library! Thanks for creating your account.\n\nPlease verify your email address before making your first purchase.",
    buttonLabel: "Verify my email",
    footer: "If you didn’t create this account, you can ignore this email.\n\nIGCSE Library",
    supportEmail: "hello@igcselibrary.com",
    googleSubject: "Welcome to IGCSE Library",
    googleMessage: "Welcome to IGCSE Library! Thanks for creating your account with Google.\n\nYour email address is already verified. Browse learning materials and open your purchased materials in My Library.",
    googleButtonLabel: "Open My Library",
  };
}

function normaliseSignupEmailTemplate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !Object.hasOwn(fields, key))) {
    throw invalid("Enter only the listed email template fields.");
  }
  const result = {};
  const defaults = defaultSignupEmailTemplate();
  for (const [field, [label, maximum]] of Object.entries(fields)) {
    const raw = optionalFields.has(field) && !Object.hasOwn(body, field) ? defaults[field] : body[field];
    if (typeof raw !== "string" || !raw.trim() || raw.trim().length > maximum ||
        (multiline.has(field) ? textControls : headerControls).test(raw)) {
      throw invalid(`Enter ${label}, up to ${maximum} characters.`, field);
    }
    const value = raw.trim().replace(/\r\n?/g, "\n");
    const withoutName = personalised.has(field) ? value.replace(/\{name\}/g, "") : value;
    if (/[{}]/.test(withoutName)) {
      throw invalid(personalised.has(field)
        ? "Use only {name} for customer names in this field."
        : "Placeholders are available only in the greeting, welcome messages and footer.", field);
    }
    result[field] = value;
  }
  result.supportEmail = result.supportEmail.toLowerCase();
  if (!validEmail(result.supportEmail)) {
    throw invalid("Enter a valid support email address, such as hello@example.com.", "supportEmail");
  }
  return result;
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function safeWebUrl(value, field) {
  let url;
  try {
    if (typeof value !== "string" || value.length > 4096 || headerControls.test(value)) throw new Error();
    url = new URL(value);
  } catch {
    throw invalid("Use a valid website address for this email.", field);
  }
  if (url.username || url.password || !["http:", "https:"].includes(url.protocol) ||
      (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw invalid("Use an HTTPS website address, or local HTTP for testing.", field);
  }
  return url.href;
}

function safeLogoUrl(value) {
  if (value === "cid:igcse-logo" || value === "/assets/igcse-logo.png") return value;
  return safeWebUrl(value, "logoUrl");
}

function renderSignupEmail(template, {
  name, verificationUrl, websiteUrl, mode = "verification", resend = false, preview = false, logoUrl = "cid:igcse-logo",
} = {}) {
  if (!["verification", "google-welcome"].includes(mode)) {
    throw invalid("Choose a verification or Google welcome email.", "mode");
  }
  const googleWelcome = mode === "google-welcome";
  const settings = normaliseSignupEmailTemplate(template ?? defaultSignupEmailTemplate());
  // Insert a customer name as text once; it must never become template syntax or HTML.
  const customerName = typeof name === "string"
    ? name.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, " ").trim().slice(0, 100) || "there"
    : "there";
  const personalise = (value) => value.replace(/\{name\}/g, () => customerName);
  const greeting = personalise(settings.greeting);
  const message = personalise(googleWelcome ? settings.googleMessage : settings.message);
  const footer = personalise(settings.footer);
  const subject = googleWelcome ? settings.googleSubject : resend ? settings.resendSubject : settings.subject;
  const buttonLabel = googleWelcome ? settings.googleButtonLabel : settings.buttonLabel;
  const url = preview ? "" : googleWelcome
    ? safeWebUrl(websiteUrl, "websiteUrl") : safeWebUrl(verificationUrl, "verificationUrl");
  const logo = safeLogoUrl(logoUrl);
  const expiry = "This link expires in 24 hours. If it expires, you can request another verification email on the website.";
  const support = `Need help? Reply to this email or contact ${settings.supportEmail}.`;
  const previewNotice = googleWelcome ? "This preview does not open your library." : "This preview cannot verify an account.";
  const previewText = `SAMPLE — PREVIEW ONLY\n${previewNotice}`;
  const text = [
    ...(preview ? [previewText] : []),
    greeting, message,
    preview ? `${buttonLabel} (sample button — not active)` : `${buttonLabel}:\n${url}`,
    ...(!googleWelcome ? [expiry] : []), footer, support,
  ].join("\n\n");
  const lines = (value) => escapeText(value).replace(/\n/g, "<br>");
  const buttonStyle = "display:inline-block;padding:16px 24px;border-radius:10px;background:#dfff58;color:#10091d;font-size:16px;font-weight:600;line-height:1.4;text-decoration:none;max-width:100%;box-sizing:border-box;";
  const button = preview
    ? `<span style="${buttonStyle}">${escapeText(buttonLabel)}</span>`
    : `<a href="${escapeText(url)}" style="${buttonStyle}">${escapeText(buttonLabel)}</a>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeText(subject)}</title></head>
<body style="margin:0;padding:0;background:#090515;color:#f7f4ff;font-family:'Avenir Next',Avenir,'Segoe UI',Helvetica,Arial,sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#090515;"><tr><td align="center" style="padding:28px 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;border-collapse:separate;">
<tr><td style="padding:0 8px 24px;"><img src="${escapeText(logo)}" alt="IGCSE Library" width="128" height="94" style="display:block;width:128px;height:auto;max-width:100%;border:0;"></td></tr>
${preview ? `<tr><td style="padding:0 8px 18px;color:#dfff58;font-size:14px;line-height:1.6;">SAMPLE — PREVIEW ONLY<br>${previewNotice}</td></tr>` : ""}
<tr><td style="padding:28px 24px;border:1px solid #704899;border-radius:16px;background:#170d2d;overflow-wrap:anywhere;word-break:break-word;">
<p style="margin:0 0 20px;font-size:21px;font-weight:500;line-height:1.5;color:#f7f4ff;">${lines(greeting)}</p>
<p style="margin:0 0 26px;font-size:16px;font-weight:400;line-height:1.75;color:#e6dff2;">${lines(message)}</p>
<p style="margin:0 0 26px;">${button}</p>
${!googleWelcome ? `<p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#c8bdd9;">${escapeText(expiry)}</p>` : ""}
${preview
    ? `<p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#c8bdd9;">${googleWelcome ? "The My Library link is inserted automatically when the real email is created." : "The customer’s verification link is inserted automatically when the real email is created."}</p>`
    : `<p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#c8bdd9;">If the button doesn’t work, copy and paste this link into your browser:<br><a href="${escapeText(url)}" style="color:#d7b6ff;text-decoration:underline;overflow-wrap:anywhere;word-break:break-all;">${escapeText(url)}</a></p>`}
<p style="margin:0;font-size:14px;font-weight:400;line-height:1.75;color:#c8bdd9;">${lines(footer)}</p>
</td></tr>
<tr><td style="padding:22px 8px 0;font-size:14px;line-height:1.7;color:#bdb4d0;overflow-wrap:anywhere;">Need help? Reply to this email or contact <a href="mailto:${escapeText(settings.supportEmail)}" style="color:#d7b6ff;text-decoration:underline;">${escapeText(settings.supportEmail)}</a>.</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}

module.exports = { defaultSignupEmailTemplate, normaliseSignupEmailTemplate, renderSignupEmail };
