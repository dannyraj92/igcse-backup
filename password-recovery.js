const crypto = require("node:crypto");
const { validEmail } = require("./application-validation");
const { accountStatus } = require("./account-lifecycle");
const { verificationBaseUrl } = require("./email-verification");

const PASSWORD_RESET_TTL = 30 * 60 * 1000;
const REQUEST_MESSAGE = "If that email has an account with a website password, we’ll send a reset link. Check your inbox and spam folder. If you sign in with Google, continue using Google.";
const LINK_MESSAGE = "This password-reset link is invalid, expired or already used. Request a new link.";
const fail = (message, statusCode = 400, field = "") =>
  Object.assign(new Error(message), { statusCode, field });
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");
const validToken = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const eligible = (user) => Boolean(user && ["customer", "admin", "tutor"].includes(user.role) &&
  typeof user.salt === "string" && user.salt && typeof user.hash === "string" && user.hash &&
  (user.role !== "customer" ||
    (["active", "deactivated"].includes(accountStatus(user)) && user.billingCancellationPending !== true)));
const credentialHash = (user) => digest(`${user.salt}:${user.hash}:${user.email}`);
const sameHash = (left, right) => validToken(left) && validToken(right) &&
  crypto.timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));

function discardResetMessage(job) {
  delete job.text;
  delete job.html;
  delete job.inlineLogo;
}

function cancelPasswordResetJobs(database, userId) {
  for (const job of database.mailOutbox || []) {
    if (job.kind !== "password-reset" || job.userId !== userId) continue;
    if (["pending", "sending"].includes(job.status)) job.status = "cancelled";
    discardResetMessage(job);
  }
}

function passwordResetObsolete(database, job, now = Date.now()) {
  if (job.kind !== "password-reset") return false;
  const user = database.users.find((item) => item.id === job.userId);
  const reset = user?.passwordReset;
  return !eligible(user) || user.email !== job.to ||
    !Number.isFinite(Date.parse(job.expiresAt)) || Date.parse(job.expiresAt) <= now ||
    !reset || reset.expiresAt !== job.expiresAt ||
    !sameHash(reset.tokenHash, job.tokenHash) ||
    !sameHash(reset.credentialHash, credentialHash(user)) ||
    !sameHash(job.credentialHash, reset.credentialHash);
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function resetEmail(user, resetUrl) {
  const name = (typeof user.name === "string" ? user.name : "")
    .replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, " ").trim().slice(0, 100) || "there";
  const subject = "Reset your IGCSE Library password";
  const text = `Hi ${name},\n\nWe received a request to reset your IGCSE Library password.\n\nReset password:\n${resetUrl}\n\nThis link expires in 30 minutes and can be used once. Your password stays unchanged until you choose a new one.\n\nIf you didn’t request this, ignore this email. Never share this link.\n\nIGCSE Library`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#090515;color:#f7f4ff;font-family:'Avenir Next',Avenir,'Segoe UI',Helvetica,Arial,sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td align="center" style="padding:28px 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;border-collapse:separate;">
<tr><td style="padding:0 8px 24px;"><img src="cid:igcse-logo" alt="IGCSE Library" width="128" style="display:block;width:128px;height:auto;max-width:100%;border:0;"></td></tr>
<tr><td style="padding:28px 24px;border:1px solid #704899;border-radius:16px;background:#170d2d;overflow-wrap:anywhere;">
<p style="margin:0 0 20px;font-size:21px;line-height:1.5;color:#f7f4ff;">Hi ${escapeText(name)},</p>
<p style="margin:0 0 26px;font-size:16px;line-height:1.75;color:#e6dff2;">We received a request to reset your IGCSE Library password.</p>
<p style="margin:0 0 26px;"><a href="${escapeText(resetUrl)}" style="display:inline-block;padding:16px 24px;border-radius:10px;background:#dfff58;color:#10091d;font-size:16px;font-weight:600;text-decoration:none;">Reset password</a></p>
<p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#c8bdd9;">This link expires in 30 minutes and can be used once. Your password stays unchanged until you choose a new one.</p>
<p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#c8bdd9;">If the button doesn’t work, copy and paste this link into your browser:<br><a href="${escapeText(resetUrl)}" style="color:#d7b6ff;word-break:break-all;">${escapeText(resetUrl)}</a></p>
<p style="margin:0;font-size:14px;line-height:1.75;color:#c8bdd9;">If you didn’t request this, ignore this email. Never share this link.<br><br>IGCSE Library</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

function createPasswordRecovery(store, { env = process.env, mailer, now = Date.now, passwordRecord } = {}) {
  if (typeof passwordRecord !== "function") throw new TypeError("Password hashing is required.");

  async function request(email) {
    if (typeof email !== "string" || !validEmail(email.trim().toLowerCase())) {
      throw fail("Enter a valid email address, such as name@example.com.", 400, "email");
    }
    const address = email.trim().toLowerCase();
    const baseUrl = verificationBaseUrl(env);
    // Configuration failures have the same response for every valid email.
    if (!baseUrl || mailer?.configured !== true ||
        typeof env.MAIL_FROM !== "string" || !validEmail(env.MAIL_FROM.trim())) {
      throw fail("Password-reset email is unavailable right now. Please try again later or contact the library.", 503);
    }
    const time = now();
    const token = crypto.randomBytes(32).toString("hex");
    const createdAt = new Date(time).toISOString();
    const expiresAt = new Date(time + PASSWORD_RESET_TTL).toISOString();
    await store.update((database) => {
      const user = database.users.find((item) => item.email === address);
      if (!eligible(user)) return;
      const previous = user.passwordReset;
      const last = Date.parse(previous?.lastRequestedAt);
      const start = Date.parse(previous?.windowStartedAt);
      const inWindow = Number.isFinite(start) && time >= start && time - start < 3600000;
      const requests = inWindow ? Number(previous.requests) || 0 : 0;
      if ((Number.isFinite(last) && time - last < 60000) || requests >= 5) return;
      cancelPasswordResetJobs(database, user.id);
      const hash = digest(token);
      const fingerprint = credentialHash(user);
      user.passwordReset = {
        tokenHash: hash, credentialHash: fingerprint, expiresAt,
        lastRequestedAt: createdAt, windowStartedAt: inWindow ? previous.windowStartedAt : createdAt,
        requests: requests + 1,
      };
      database.mailOutbox ||= [];
      database.mailOutbox.push({
        id: crypto.randomUUID(), kind: "password-reset", userId: user.id, to: user.email,
        ...resetEmail(user, `${baseUrl}/reset-password#/reset-password?token=${token}`),
        inlineLogo: true, tokenHash: hash, credentialHash: fingerprint, expiresAt,
        status: "pending", attempts: 0, createdAt, nextAttemptAt: createdAt,
      });
    });
    return { message: REQUEST_MESSAGE };
  }

  async function reset(body) {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => !["token", "newPassword", "confirmPassword"].includes(key))) {
      throw fail("Enter the reset link and your new password.");
    }
    if (!validToken(body.token)) throw fail(LINK_MESSAGE, 400, "token");
    if (typeof body.newPassword !== "string" || body.newPassword.length < 15 || body.newPassword.length > 128) {
      throw fail("Use a password between 15 and 128 characters.", 400, "newPassword");
    }
    if (body.confirmPassword !== body.newPassword) {
      throw fail("The passwords do not match.", 400, "confirmPassword");
    }
    const hash = digest(body.token);
    // Make hashing independent of whether a well-formed token belongs to an account.
    const credentials = passwordRecord(body.newPassword);
    return store.update((database) => {
      const user = database.users.find((item) => sameHash(item.passwordReset?.tokenHash, hash));
      const saved = user?.passwordReset;
      if (!eligible(user) || !saved ||
          !Number.isFinite(Date.parse(saved.expiresAt)) || Date.parse(saved.expiresAt) <= now() ||
          !sameHash(saved.credentialHash, credentialHash(user))) {
        throw fail(LINK_MESSAGE, 400, "token");
      }
      Object.assign(user, credentials);
      // A reset must invalidate in-flight logins even when tests or clock
      // precision give consecutive password changes the same millisecond.
      const previousChange = Date.parse(user.passwordChangedAt);
      const changedAt = Math.max(now(), Number.isFinite(previousChange) ? previousChange + 1 : 0);
      user.passwordChangedAt = new Date(changedAt).toISOString();
      delete user.passwordReset;
      cancelPasswordResetJobs(database, user.id);
      database.sessions = (database.sessions || []).filter((session) => session.userId !== user.id);
      return {
        userId: user.id,
        message: "Your password has been reset. Sign in with your new password. All previous sessions have been signed out.",
      };
    });
  }

  return { request, reset };
}

module.exports = {
  createPasswordRecovery, cancelPasswordResetJobs, passwordResetObsolete,
  PASSWORD_RESET_TTL, REQUEST_MESSAGE,
};
