const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { accountStatus } = require("./account-lifecycle");
const { passwordResetObsolete } = require("./password-recovery");

const validAddress = (value) => typeof value === "string" && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);

function createMailer(env = process.env) {
  const port = Number(env.SMTP_PORT || 587);
  const configured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD &&
    validAddress(env.MAIL_FROM) && Number.isInteger(port) && port > 0 && port <= 65535);
  let transport;
  return {
    configured,
    async send(message) {
      if (!configured) throw new Error("Email settings are not configured.");
      // Port 465 uses implicit TLS. Other ports must upgrade to TLS before authentication.
      transport ||= require("nodemailer").createTransport({
        host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      });
      const result = await transport.sendMail({
        from: { name: "IGCSE Library", address: env.MAIL_FROM },
        to: message.to, subject: message.subject, text: message.text,
        ...(typeof message.html === "string" ? { html: message.html } : {}),
        ...(message.inlineLogo === true ? { attachments: [{
          filename: "igcse-library.png", content: fs.readFileSync(path.join(__dirname, "assets", "igcse-logo.png")),
          cid: "igcse-logo", contentType: "image/png", contentDisposition: "inline",
        }] } : {}),
        disableFileAccess: true, disableUrlAccess: true,
      });
      if (!result.accepted?.some((address) => address.toLowerCase() === message.to.toLowerCase())) {
        throw new Error("The email provider did not accept this message.");
      }
      return result.messageId;
    },
    close() { transport?.close(); },
  };
}

function applicationEmails(tutor, adminEmail, baseUrl) {
  if (!validAddress(adminEmail)) throw new Error("A valid admin notification email is required.");
  const createdAt = new Date().toISOString();
  return [
    {
      kind: "admin", to: adminEmail, subject: "New tutor application — IGCSE Library",
      text: `A new tutor application has been received.\n\nName: ${tutor.name}\nEmail: ${tutor.email}\nPhone: ${tutor.mobileNumber}\nSubjects: ${tutor.subjects.join(", ")}\nYears: ${tutor.yearGroups.join(", ")}\nReference: ${tutor.applicationId}\n\nSign in to the Admin Dashboard and open Tutor applications to review the qualifications, experience, photo and CV.\n${baseUrl}/#/admin\n\nAttachments are stored privately, not included in this email.`,
    },
    {
      kind: "applicant", to: tutor.email, subject: "We received your tutor application",
      text: `Hi ${tutor.name},\n\nThank you for applying to be a tutor at IGCSE Library. We have received your application, profile photo and CV.\n\nOur team will review your qualifications, experience and teaching preferences, then contact you about the next steps. This confirms receipt only; it does not approve your application or create a tutor account.\n\nApplication reference: ${tutor.applicationId}\n\nIGCSE Library`,
    },
  ].map((job) => ({
    ...job, id: crypto.randomUUID(), applicationId: tutor.applicationId,
    status: "pending", attempts: 0, createdAt, nextAttemptAt: createdAt,
  }));
}

function mailSummary(database, applicationId) {
  const jobs = database.mailOutbox.filter((job) => job.applicationId === applicationId);
  return Object.fromEntries(["admin", "applicant"].map((kind) => {
    const job = jobs.find((item) => item.kind === kind);
    return [kind, { status: job?.status || "pending", attempts: job?.attempts || 0, sentAt: job?.sentAt || null }];
  }));
}

function createOutboxWorker(store, mailer, { now = Date.now } = {}) {
  let running = false;
  const signupEmail = (job) => ["email-verification", "google-welcome"].includes(job.kind);
  const privateLinkEmail = (job) => signupEmail(job) || job.kind === "password-reset";
  const welcomeObsolete = (job, user) =>
    !user || user.role !== "customer" || accountStatus(user) !== "active" ||
    !user.googleSubject || !user.emailVerifiedAt || user.email !== job.to;
  const expired = (job) =>
    !Number.isFinite(Date.parse(job.expiresAt)) || Date.parse(job.expiresAt) <= now();
  function obsolete(database, job) {
    const user = database.users.find((item) => item.id === job.userId);
    if (job.kind === "password-reset") return passwordResetObsolete(database, job, now());
    if (job.kind === "google-welcome") return welcomeObsolete(job, user);
    return job.kind === "email-verification" &&
      (!user || accountStatus(user) !== "active" || expired(job) ||
        user.emailVerifiedAt || user.emailVerification?.tokenHash !== job.tokenHash || user.email !== job.to);
  }
  function retire(job) {
    if (["pending", "sending"].includes(job.status)) {
      job.status = ["email-verification", "password-reset"].includes(job.kind) && expired(job) ? "expired" : "cancelled";
    }
    delete job.text; delete job.html; delete job.inlineLogo;
  }
  return {
    async flush(applicationId, force = false, scope = {}) {
      if (running) return;
      running = true;
      try {
        // Retire private links even if SMTP is disabled or the next retry is later.
        const snapshot = await store.read();
        const retired = snapshot.mailOutbox.filter((job) => obsolete(snapshot, job))
          .filter((job) => ["pending", "sending"].includes(job.status) || job.text || job.html || job.inlineLogo);
        if (retired.length) await store.update((database) => {
          for (const job of retired) {
            const saved = database.mailOutbox.find((item) => item.id === job.id);
            if (saved && obsolete(database, saved)) retire(saved);
          }
        });
        if (!mailer.configured) return;
        // Bound each batch. Failed jobs remain on disk and can be retried by the owner.
        const jobs = (await store.read()).mailOutbox.filter((job) =>
          job.status === "pending" && (!applicationId || job.applicationId === applicationId) &&
          (!scope.verificationUserId || (job.kind === "email-verification" && job.userId === scope.verificationUserId)) &&
          (!scope.signupUserId || (signupEmail(job) && job.userId === scope.signupUserId)) &&
          (!scope.passwordResetUserId || (job.kind === "password-reset" && job.userId === scope.passwordResetUserId)) &&
          (force || new Date(job.nextAttemptAt).getTime() <= now() ||
            (job.kind === "email-verification" &&
              (!Number.isFinite(Date.parse(job.expiresAt)) || Date.parse(job.expiresAt) <= now())))).slice(0, 10);
        for (const selected of jobs) {
          // Claim inside the database transaction. Multiple app processes may
          // select the same pending snapshot; only one is allowed to send.
          const job = await store.update((database) => {
            const current = database.mailOutbox.find((item) => item.id === selected.id);
            if (!current || current.status !== "pending") return null;
            if (obsolete(database, current)) { retire(current); return null; }
            current.status = "sending";
            current.sendingStartedAt = new Date(now()).toISOString();
            return current;
          });
          if (!job) continue;
          let messageId, accepted = false;
          try {
            messageId = await mailer.send(job);
            accepted = true;
          } catch {
            // The provider error may contain secrets. Keep only a generic note.
          }
          // Keep this commit outside the SMTP catch. If it fails after delivery,
          // the durable "sending" claim must never be automatically retried.
          await store.update((database) => {
            const current = database.mailOutbox.find((item) => item.id === job.id);
            if (!current) return;
            current.attempts++;
            if (accepted) {
              if (current.status === "sending") current.status = "sent";
              current.sentAt = new Date(now()).toISOString();
              current.messageId = messageId || "";
              delete current.lastError;
              if (privateLinkEmail(current)) {
                delete current.text; delete current.html; delete current.inlineLogo;
              }
            } else {
              if (current.status === "sending") current.status = "pending";
              current.lastError = "Email provider did not confirm acceptance. Check email settings and retry.";
              const delay = Math.min(24 * 60 * 60 * 1000, 60000 * 2 ** Math.min(current.attempts, 10));
              current.nextAttemptAt = new Date(now() + delay).toISOString();
            }
            if (privateLinkEmail(current) && obsolete(database, current)) retire(current);
          });
        }
      } finally { running = false; }
    },
  };
}

module.exports = { createMailer, applicationEmails, createOutboxWorker, mailSummary, validAddress };
