const crypto = require("node:crypto");
const { validEmail } = require("./application-validation");
const {
  defaultSignupEmailTemplate, normaliseSignupEmailTemplate, renderSignupEmail,
} = require("./signup-email");

const VERIFICATION_TTL = 24 * 60 * 60 * 1000;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const tokenHash = (token) => crypto.createHash("sha256").update(token).digest("hex");
const needsEmailVerification = (user) =>
  user?.role === "customer" && user.emailVerificationRequired === true && !user.emailVerifiedAt;

function verificationBaseUrl(env) {
  try {
    const url = new URL(env.PUBLIC_BASE_URL || "");
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
        !["http:", "https:"].includes(url.protocol) ||
        (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) return "";
    return url.origin;
  } catch { return ""; }
}

function discardVerificationMessage(job) {
  // Tokens must be available only while a private email is waiting to be sent.
  delete job.text;
  delete job.html;
  delete job.inlineLogo;
}

function cancelVerificationJobs(database, userId) {
  for (const job of database.mailOutbox) {
    if (job.kind !== "email-verification" || job.userId !== userId) continue;
    if (["pending", "sending"].includes(job.status)) job.status = "cancelled";
    discardVerificationMessage(job);
  }
}

function createEmailVerification(store, { env = process.env, mailer, now = Date.now } = {}) {
  function delivery() {
    const sender = typeof env.MAIL_FROM === "string" ? env.MAIL_FROM.trim() : "";
    const baseUrlReady = Boolean(verificationBaseUrl(env));
    return {
      configured: mailer?.configured === true, sender: validEmail(sender) ? sender : "",
      senderName: "IGCSE Library", baseUrlReady,
      ready: mailer?.configured === true && validEmail(sender) && baseUrlReady,
    };
  }

  function template(database) {
    return normaliseSignupEmailTemplate(database.signupEmailTemplate || defaultSignupEmailTemplate());
  }

  async function info() {
    return { template: template(await store.read()), defaults: defaultSignupEmailTemplate(), delivery: delivery() };
  }

  function queue(database, user, { resend = false } = {}) {
    if (!needsEmailVerification(user)) return { required: false, message: "Your account can make purchases." };
    if (!delivery().ready) {
      return {
        required: true, delivery: "unavailable",
        message: "Your account is ready for browsing. Verification email is unavailable right now. Please try resending later or contact the library.",
      };
    }
    const time = now();
    const previous = user.emailVerification;
    const lastRequested = Date.parse(previous?.lastRequestedAt);
    if (Number.isFinite(lastRequested) && time - lastRequested < 60000) {
      throw fail("Please wait one minute before requesting another verification email.", 429);
    }
    const windowStart = Date.parse(previous?.windowStartedAt);
    const inWindow = Number.isFinite(windowStart) && time - windowStart < 60 * 60 * 1000;
    const requests = inWindow ? Number(previous.requests) || 0 : 0;
    if (requests >= 5) throw fail("Too many verification emails requested. Please try again in an hour.", 429);
    const token = crypto.randomBytes(32).toString("hex");
    const createdAt = new Date(time).toISOString();
    const expiresAt = new Date(time + VERIFICATION_TTL).toISOString();
    const hash = tokenHash(token);
    const message = renderSignupEmail(template(database), {
      name: user.name, email: user.email, resend,
      verificationUrl: `${verificationBaseUrl(env)}/verify-email#/verify-email?token=${token}`,
    });
    cancelVerificationJobs(database, user.id);
    user.emailVerification = {
      tokenHash: hash, expiresAt, lastRequestedAt: createdAt,
      windowStartedAt: inWindow ? previous.windowStartedAt : createdAt, requests: requests + 1,
    };
    database.mailOutbox.push({
      id: crypto.randomUUID(), kind: "email-verification", userId: user.id,
      to: user.email, ...message, inlineLogo: true, tokenHash: hash, expiresAt,
      status: "pending", attempts: 0, createdAt, nextAttemptAt: createdAt,
    });
    return {
      required: true, delivery: "pending",
      message: "Check your inbox for a verification email. The link expires in 24 hours.",
    };
  }

  function queueGoogleWelcome(database, user) {
    if (user.role !== "customer" || !user.googleSubject || !user.emailVerifiedAt ||
        needsEmailVerification(user)) return;
    if (database.mailOutbox.some((job) => job.kind === "google-welcome" && job.userId === user.id)) return;
    const baseUrl = verificationBaseUrl(env);
    if (!baseUrl) return;
    const createdAt = new Date(now()).toISOString();
    // Keep this pending if SMTP is temporarily disabled; the worker can deliver
    // it after the private email settings are restored.
    const message = renderSignupEmail(template(database), {
      mode: "google-welcome", name: user.name, websiteUrl: `${baseUrl}/#/library`,
    });
    database.mailOutbox.push({
      id: crypto.randomUUID(), kind: "google-welcome", userId: user.id,
      to: user.email, ...message, inlineLogo: true,
      status: "pending", attempts: 0, createdAt, nextAttemptAt: createdAt,
    });
  }

  function verify(token) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      throw fail("This verification link is invalid or has expired. Request a new email.");
    }
    const hash = tokenHash(token);
    return store.update((database) => {
      const user = database.users.find((candidate) => {
        const saved = candidate.emailVerification?.tokenHash;
        return typeof saved === "string" && /^[a-f0-9]{64}$/.test(saved) &&
          crypto.timingSafeEqual(Buffer.from(saved, "hex"), Buffer.from(hash, "hex"));
      });
      if (!user || !needsEmailVerification(user) ||
          !Number.isFinite(Date.parse(user.emailVerification.expiresAt)) ||
          Date.parse(user.emailVerification.expiresAt) <= now()) {
        throw fail("This verification link is invalid, expired or already used. Request a new email.");
      }
      user.emailVerifiedAt = new Date(now()).toISOString();
      // Discard the hash after use; neither a replay nor an old queued email can reactivate it.
      delete user.emailVerification.tokenHash;
      delete user.emailVerification.expiresAt;
      cancelVerificationJobs(database, user.id);
      return user.id;
    });
  }

  function resend(userId) {
    if (!delivery().ready) throw fail("Verification email is unavailable. Please try again later or contact the library.", 503);
    return store.update((database) => {
      const user = database.users.find((item) => item.id === userId && item.role === "customer");
      if (!user) throw fail("Sign in to request a verification email.", 401);
      return queue(database, user, { resend: true });
    });
  }

  async function save(body) {
    const saved = normaliseSignupEmailTemplate(body);
    await store.update((database) => { database.signupEmailTemplate = saved; });
    return saved;
  }

  function emailMode(mode = "verification") {
    if (!["verification", "google-welcome"].includes(mode)) throw fail("Choose a valid email type.");
    return mode;
  }

  function preview(body, mode) {
    return renderSignupEmail(normaliseSignupEmailTemplate(body), {
      name: "Sample customer", email: "sample@example.test", preview: true, mode: emailMode(mode),
      logoUrl: "/assets/igcse-logo.png",
    });
  }

  function testResult(record) {
    return {
      requestId: record.id, recipient: record.recipient, status: record.status,
      message: record.status === "sent" ? "Test email accepted by the provider. Check your inbox and spam folder."
        : record.status === "sending" ? "This test email is still processing. Do not send another copy yet."
          : "The provider did not confirm the test email. Check your email service before trying again.",
    };
  }

  async function sendTest(adminId, body) {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => !["template", "requestId", "mode"].includes(key)) ||
        typeof body.requestId !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.requestId)) {
      throw fail("Send the email template and a valid test request reference.");
    }
    const mode = emailMode(body.mode);
    const proposed = normaliseSignupEmailTemplate(body.template);
    const id = body.requestId.toLowerCase();
    const fingerprintFor = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
    const fingerprint = fingerprintFor(
      mode === "verification" ? proposed : { template: proposed, mode },
    );
    // Recognise verification tests saved before the Google fields were added.
    const acceptedFingerprints = [fingerprint];
    if (mode === "verification") {
      acceptedFingerprints.push(fingerprintFor(Object.fromEntries(Object.entries(proposed)
        .filter(([key]) => !["googleSubject", "googleMessage", "googleButtonLabel"].includes(key)))));
    }
    const previous = (await store.read()).signupEmailTests?.find((item) => item.id === id);
    if (previous) {
      if (previous.adminId !== adminId || !acceptedFingerprints.includes(previous.fingerprint)) {
        throw fail("Start a new test after changing the template.", 409);
      }
      return testResult(previous);
    }
    if (!delivery().ready) throw fail("Configure the sender mailbox and PUBLIC_BASE_URL before sending a test email.", 503);
    const claim = await store.update((database) => {
      const previous = database.signupEmailTests?.find((item) => item.id === id);
      if (previous) {
        if (previous.adminId !== adminId || !acceptedFingerprints.includes(previous.fingerprint)) {
          throw fail("Start a new test after changing the template.", 409);
        }
        return { record: previous, claimed: false };
      }
      const admin = database.users.find((user) => user.id === adminId && user.role === "admin");
      if (!admin || !validEmail(admin.email)) throw fail("Admin sign-in with a valid email address is required.", 403);
      database.signupEmailTests ||= [];
      const recent = database.signupEmailTests.filter((item) =>
        item.adminId === adminId && Date.parse(item.createdAt) > now() - 3600000);
      if (recent.length >= 5) throw fail("Please wait before sending more test emails. The limit is five per hour.", 429);
      const saved = {
        id, adminId, recipient: admin.email, fingerprint, status: "sending",
        createdAt: new Date(now()).toISOString(),
      };
      database.signupEmailTests.push(saved);
      return { record: saved, claimed: true };
    });
    const record = claim.record;
    if (!claim.claimed) return testResult(record);
    try {
      const message = renderSignupEmail(proposed, {
        name: "Sample customer", email: record.recipient, preview: true, mode,
      });
      await mailer.send({
        to: record.recipient, ...message, subject: `[Test] ${message.subject}`, inlineLogo: true,
      });
      await store.update((database) => {
        const saved = database.signupEmailTests.find((item) => item.id === id);
        saved.status = "sent";
        saved.sentAt = new Date(now()).toISOString();
      });
    } catch {
      // A timeout can occur after SMTP accepted a message. Never automatically resend a test.
      await store.update((database) => {
        database.signupEmailTests.find((item) => item.id === id).status = "unconfirmed";
      });
    }
    return testResult((await store.read()).signupEmailTests.find((item) => item.id === id));
  }

  return { delivery, info, queue, queueGoogleWelcome, verify, resend, save, preview, sendTest };
}

module.exports = {
  createEmailVerification, needsEmailVerification, verificationBaseUrl,
  cancelVerificationJobs, discardVerificationMessage, VERIFICATION_TTL,
};
