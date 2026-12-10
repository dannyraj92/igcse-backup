const contentDefaults = {
  status: "A little library upkeep",
  headline: "Back to learning\nsoon.",
  description: "IGCSE Library is temporarily down for maintenance. Please check back shortly.",
  retryLabel: "Try again",
  thanks: "Thank you for your patience.",
  bookTitle: "A short\nstudy break.",
  bookCaption: "We'll be back soon",
  footerText: "Good things take a little upkeep.",
};
const limits = { status: 100, headline: 120, description: 1000, retryLabel: 40,
  thanks: 200, bookTitle: 80, bookCaption: 100, footerText: 200 };

function defaultMaintenance() {
  return { enabled: false, timerEnabled: false, endAction: "automatic",
    duration: { months: 0, days: 0, hours: 0, minutes: 30 },
    startedAt: null, endsAt: null, content: { ...contentDefaults } };
}

function invalid(message, field) {
  return Object.assign(new Error(message), { statusCode: 400, field });
}

// Calendar months, clamped to the last day of the destination month.
function maintenanceEnd(start, duration) {
  const date = new Date(start);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + duration.months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  date.setUTCDate(date.getUTCDate() + duration.days);
  date.setUTCHours(date.getUTCHours() + duration.hours);
  date.setUTCMinutes(date.getUTCMinutes() + duration.minutes);
  return date.toISOString();
}

function maintenanceSettings(body, previous = defaultMaintenance(), now = Date.now()) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["enabled", "timerEnabled", "duration", "endAction", "content", "restartTimer"].includes(key))) {
    throw invalid("Enter the maintenance settings.", "");
  }
  for (const field of ["enabled", "timerEnabled"]) {
    if (typeof body[field] !== "boolean") throw invalid("Choose on or off.", field);
  }
  if (body.restartTimer !== undefined && typeof body.restartTimer !== "boolean") {
    throw invalid("Choose whether to restart the timer.", "restartTimer");
  }
  if (!["automatic", "manual"].includes(body.endAction)) {
    throw invalid("Choose automatic or manual reopening.", "endAction");
  }
  const duration = {};
  if (!body.duration || typeof body.duration !== "object" || Array.isArray(body.duration) ||
      Object.keys(body.duration).some((key) => !["months", "days", "hours", "minutes"].includes(key))) {
    throw invalid("Enter the timer duration.", "minutes");
  }
  for (const [field, max] of Object.entries({ months: 120, days: 365, hours: 23, minutes: 59 })) {
    const value = body.duration[field];
    if (!Number.isInteger(value) || value < 0 || value > max) {
      throw invalid(`Enter a whole number from 0 to ${max}.`, field);
    }
    duration[field] = value;
  }
  if (body.enabled && body.timerEnabled && !Object.values(duration).some(Boolean)) {
    throw invalid("Set a duration longer than zero before enabling the timer.", "minutes");
  }
  if (!body.content || typeof body.content !== "object" || Array.isArray(body.content) ||
      Object.keys(body.content).some((key) => !Object.hasOwn(contentDefaults, key))) {
    throw invalid("Enter the maintenance page text.", "headline");
  }
  const content = {};
  for (const [field, max] of Object.entries(limits)) {
    const value = body.content[field];
    if (typeof value !== "string" || !value.trim() || value.trim().length > max ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
      throw invalid(`Enter text up to ${max} characters.`, field);
    }
    content[field] = value.trim();
  }
  const result = { enabled: body.enabled, timerEnabled: body.timerEnabled,
    duration, endAction: body.endAction, content, startedAt: null, endsAt: null };
  if (result.enabled && result.timerEnabled) {
    const changed = !previous.enabled || !previous.timerEnabled || !previous.endsAt ||
      Object.keys(duration).some((key) => duration[key] !== previous.duration?.[key]);
    result.startedAt = changed || body.restartTimer ? new Date(now).toISOString() : previous.startedAt;
    result.endsAt = changed || body.restartTimer ? maintenanceEnd(now, duration) : previous.endsAt;
  }
  return result;
}

function publicMaintenance(settings, now = Date.now()) {
  const defaults = defaultMaintenance();
  const current = settings || defaults;
  return { ...defaults, ...current, enabled: current.enabled === true,
    content: { ...defaults.content, ...current.content }, serverNow: new Date(now).toISOString() };
}

function maintenanceExpired(settings, now = Date.now()) {
  return settings?.enabled === true && settings.timerEnabled === true &&
    settings.endAction === "automatic" && settings.endsAt &&
    Date.parse(settings.endsAt) <= now;
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function maintenancePage(settings, { preview = false } = {}) {
  const current = publicMaintenance(settings, settings?.serverNow ? Date.parse(settings.serverNow) : Date.now());
  const text = (key) => escapeText(current.content[key]);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#090515">
<title>Back soon · IGCSE Library</title><link rel="icon" href="/assets/favicon.png">
<link rel="stylesheet" href="/maintenance.css"><script src="/maintenance-page.js" defer></script></head>
<body data-preview="${preview}" data-ends-at="${escapeText(current.timerEnabled ? current.endsAt || "" : "")}" data-end-action="${escapeText(current.endAction)}" data-server-now="${escapeText(current.serverNow)}" data-content="${escapeText(JSON.stringify(current.content))}">
<header class="site-header"><img class="logo" src="/assets/igcse-logo.png" alt="IGCSE Library" width="575" height="423"><a class="admin-link" href="/admin#/admin">${preview ? "Back to Admin Dashboard" : "Admin sign-in"}</a></header>
${preview ? '<p class="preview-notice">Preview of the saved maintenance page. This does not enable maintenance mode.</p>' : ""}
<main id="main-content"><section class="maintenance" aria-labelledby="maintenance-title">
<div class="message"><p class="status"><span aria-hidden="true"></span>${text("status")}</p>
<h1 id="maintenance-title">${text("headline")}</h1><p class="explanation">${text("description")}</p>
<div class="maintenance-timer" ${current.timerEnabled && current.endsAt ? "" : "hidden"}>
<p id="timer-label">${current.endAction === "automatic" ? "The library reopens in" : "Maintenance time remaining"}</p>
<div id="maintenance-countdown" role="timer" aria-label="Maintenance time remaining">Checking remaining time…</div>
<p id="timer-note" class="thanks">${current.endAction === "manual" ? "The library will reopen after the administrator finishes maintenance." : ""}</p></div>
<button class="retry-button" id="retry-button" type="button">${text("retryLabel")}<span aria-hidden="true">↻</span></button>
<p class="thanks">${text("thanks")}</p><noscript><p class="no-script">Refresh this page to check whether the library is back.</p></noscript></div>
<div class="illustration" aria-hidden="true"><div class="book-shadow"></div><div class="paper paper-back"></div><div class="paper paper-middle"></div><div class="book"><div class="bookmark"></div>
<svg class="book-symbol" viewBox="0 0 100 80" fill="none"><path d="M50 66c-12-10-23-14-39-12V13c16-2 28 2 39 12m0 41c12-10 23-14 39-12V13c-16-2-28 2-39 12m0 41V25" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 24c9 0 15 2 20 6m18 0c5-4 11-6 20-6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
<span class="book-title">${text("bookTitle")}</span><span class="book-rule"></span><span class="book-caption">${text("bookCaption")}</span></div>
<svg class="spark spark-one" viewBox="0 0 40 40"><path d="M20 0c2 14 6 18 20 20-14 2-18 6-20 20C18 26 14 22 0 20 14 18 18 14 20 0Z" fill="currentColor"/></svg>
<svg class="spark spark-two" viewBox="0 0 40 40"><path d="M20 0c2 14 6 18 20 20-14 2-18 6-20 20C18 26 14 22 0 20 14 18 18 14 20 0Z" fill="currentColor"/></svg></div>
</section></main><footer class="site-footer"><p>${text("footerText")}</p><p>IGCSE Library</p></footer></body></html>`;
}

module.exports = { defaultMaintenance, maintenanceSettings, maintenanceEnd, maintenanceExpired,
  publicMaintenance, maintenancePage };
