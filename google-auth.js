const crypto = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");
const { validEmail } = require("./application-validation");

const fail = (message, statusCode = 401, code) =>
  Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

function createGoogleAuth(env = process.env, client) {
  const clientId = (env.GOOGLE_CLIENT_ID || "").trim();
  const configured = /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId);
  const verifier = client || new OAuth2Client({
    clientId, transporterOptions: { timeout: 10000 },
  });
  return {
    settings: { configured, clientId: configured ? clientId : "" },
    async verify(credential, nonce) {
      if (!configured) throw fail("Google sign-in is not configured yet.", 503);
      if (typeof credential !== "string" || credential.length > 16000 ||
          !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential)) {
        throw fail("Google sign-in could not be verified. Please try again.");
      }
      let payload;
      try {
        // The official SDK verifies Google's signature, issuer, audience and expiry.
        const ticket = await verifier.verifyIdToken({ idToken: credential, audience: clientId });
        payload = ticket.getPayload();
      } catch {
        // Never return or log SDK errors: they may contain the ID token.
        throw fail("Google sign-in could not be verified. Please try again.");
      }
      if (!payload || payload.aud !== clientId ||
          !["accounts.google.com", "https://accounts.google.com"].includes(payload.iss) ||
          !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now() ||
          !Number.isFinite(payload.iat) || payload.iat * 1000 > Date.now() + 120000 ||
          typeof payload.nonce !== "string" || !/^[a-f0-9]{64}$/.test(payload.nonce) || typeof nonce !== "string" ||
          payload.nonce.length !== nonce.length ||
          !crypto.timingSafeEqual(Buffer.from(payload.nonce), Buffer.from(nonce))) {
        throw fail("Google sign-in has expired or could not be verified. Please try again.");
      }
      const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
      if (typeof payload.sub !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(payload.sub) ||
          payload.email_verified !== true || !validEmail(email)) {
        throw fail("Use a Google account with a verified email address.");
      }
      const name = typeof payload.name === "string"
        ? payload.name.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 100) : "";
      return {
        subject: payload.sub, email, name: /\p{L}/u.test(name) ? name : "Library customer",
        // Google is authoritative for Gmail and verified Workspace addresses.
        // Other Google accounts still confirm ownership through our email link.
        emailAuthoritative: email.endsWith("@gmail.com") ||
          (typeof payload.hd === "string" && Boolean(payload.hd.trim())),
      };
    },
  };
}

module.exports = { createGoogleAuth };
