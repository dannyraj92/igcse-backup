const test = require("node:test");
const assert = require("node:assert/strict");
const {
  defaultSignupEmailTemplate, normaliseSignupEmailTemplate, renderSignupEmail,
} = require("../signup-email");

const link = "https://library.example.test/#/verify-email?token=fixture-token&source=email";
const options = { name: "QA Parent", email: "parent@example.test", verificationUrl: link };

function invalid(body, field) {
  assert.throws(() => normaliseSignupEmailTemplate(body), (error) =>
    error.statusCode === 400 && (!field || error.field === field));
}

test("defaults are independent editable values and retain the approved sender support address", () => {
  const first = defaultSignupEmailTemplate();
  first.subject = "Changed locally";
  assert.equal(defaultSignupEmailTemplate().subject, "Welcome to IGCSE Library — verify your email");
  assert.equal(defaultSignupEmailTemplate().supportEmail, "hello@igcselibrary.com");
  assert.deepEqual(normaliseSignupEmailTemplate(defaultSignupEmailTemplate()), defaultSignupEmailTemplate());
});

test("normalisation accepts exact limits, trims text, normalises line breaks and support address", () => {
  const body = { ...defaultSignupEmailTemplate(), subject: ` ${"s".repeat(160)} `,
    greeting: "g".repeat(200), message: "m".repeat(3000), buttonLabel: "b".repeat(60),
    footer: "f".repeat(1500), resendSubject: "r".repeat(160), supportEmail: " HELLO@EXAMPLE.TEST ",
    googleSubject: "g".repeat(160), googleMessage: "w".repeat(3000), googleButtonLabel: "o".repeat(60) };
  const saved = normaliseSignupEmailTemplate(body);
  assert.equal(saved.subject.length, 160);
  assert.equal(saved.supportEmail, "hello@example.test");
  assert.equal(normaliseSignupEmailTemplate({ ...body, message: "First\r\n\r\nSecond\rThird" }).message,
    "First\n\nSecond\nThird");
  assert.equal(body.supportEmail, " HELLO@EXAMPLE.TEST ");
  assert.equal(normaliseSignupEmailTemplate({ ...body, googleMessage: "Hello {name}\r\n\r\nWelcome\rBack" }).googleMessage,
    "Hello {name}\n\nWelcome\nBack");
});

test("legacy seven-field templates receive independent Google welcome defaults", () => {
  const legacy = defaultSignupEmailTemplate();
  delete legacy.googleSubject;
  delete legacy.googleMessage;
  delete legacy.googleButtonLabel;
  const saved = normaliseSignupEmailTemplate(legacy);
  assert.deepEqual(saved, defaultSignupEmailTemplate());
  assert.equal(Object.keys(legacy).length, 7);
  assert.equal(saved.googleSubject, "Welcome to IGCSE Library");
  assert.equal(saved.googleButtonLabel, "Open My Library");
  assert.match(saved.googleMessage, /email address is already verified/);
  assert.match(saved.googleMessage, /purchased materials in My Library/);
  for (const field of ["googleSubject", "googleMessage", "googleButtonLabel"]) {
    const partial = { ...defaultSignupEmailTemplate() };
    delete partial[field];
    assert.equal(normaliseSignupEmailTemplate(partial)[field], saved[field]);
  }
});

test("unknown or missing fields, empty values, wrong types and excessive values are rejected", () => {
  for (const value of [null, [], "", 12, { ...defaultSignupEmailTemplate(), html: "<script>bad()</script>" }]) invalid(value);
  const defaults = defaultSignupEmailTemplate();
  for (const field of Object.keys(defaults)) {
    if (!field.startsWith("google")) {
      const missing = { ...defaults };
      delete missing[field];
      invalid(missing, field);
    }
    for (const value of [null, 12, [], {}, "", " \n "]) invalid({ ...defaults, [field]: value }, field);
  }
  for (const [field, length] of Object.entries({
    subject: 161, resendSubject: 161, greeting: 201, message: 3001, buttonLabel: 61, footer: 1501, supportEmail: 255,
    googleSubject: 161, googleMessage: 3001, googleButtonLabel: 61,
  })) invalid({ ...defaults, [field]: "x".repeat(length) }, field);
});

test("header injection and hidden control characters fail without reflecting the submitted input", () => {
  const defaults = defaultSignupEmailTemplate();
  const injected = "PRIVATE_INJECTION\r\nBcc: attacker@example.test";
  for (const field of ["subject", "resendSubject", "greeting", "buttonLabel", "supportEmail",
    "googleSubject", "googleButtonLabel"]) {
    assert.throws(() => normaliseSignupEmailTemplate({ ...defaults, [field]: injected }), (error) =>
      error.statusCode === 400 && error.field === field && !error.message.includes("PRIVATE_INJECTION"));
    for (const control of ["\t", "\n", "\r", "\u0000", "\u007f", "\u0085", "\u2028", "\u2029"]) {
      invalid({ ...defaults, [field]: `Before${control}After` }, field);
    }
  }
  for (const field of ["message", "footer", "googleMessage"]) {
    for (const control of ["\u0000", "\u000b", "\u007f", "\u0085", "\u2028", "\u2029"]) {
      invalid({ ...defaults, [field]: `Before${control}After` }, field);
    }
  }
});

test("only the exact name placeholder is allowed and only in personalised greeting, messages and footer", () => {
  const defaults = defaultSignupEmailTemplate();
  for (const field of ["greeting", "message", "footer", "googleMessage"]) {
    assert.equal(normaliseSignupEmailTemplate({ ...defaults, [field]: "Hello {name}, {name}" })[field],
      "Hello {name}, {name}");
    for (const value of ["{email}", "{verificationUrl}", "{{name}}", "{Name}", "{ name }", "{", "}"]) {
      invalid({ ...defaults, [field]: value }, field);
    }
  }
  for (const field of ["subject", "resendSubject", "buttonLabel", "supportEmail", "googleSubject", "googleButtonLabel"]) {
    invalid({ ...defaults, [field]: "{name}" }, field);
  }
});

test("support addresses must be single real email-shaped addresses without markup or recipient injection", () => {
  for (const supportEmail of ["hello", "hello@localhost", "Parent <parent@example.test>",
    "one@example.test,two@example.test", "hello@-example.test", "hello@example..test"]) {
    invalid({ ...defaultSignupEmailTemplate(), supportEmail }, "supportEmail");
  }
});

test("real messages include names, the fixed 24-hour notice, button, link fallback and plain text", () => {
  const result = renderSignupEmail(defaultSignupEmailTemplate(), options);
  assert.deepEqual(Object.keys(result).sort(), ["html", "subject", "text"]);
  assert.match(result.subject, /^Welcome to IGCSE Library/);
  for (const text of [result.html, result.text]) {
    assert.match(text, /Hi QA Parent,/);
    assert.match(text, /before making your first purchase/);
    assert.match(text, /expires in 24 hours/);
    assert.match(text, /request another verification email/);
    assert.match(text, /hello@igcselibrary\.com/);
  }
  assert.match(result.html, /href="https:\/\/library\.example\.test\/#\/verify-email\?token=fixture-token&amp;source=email"/);
  assert.match(result.html, /copy and paste this link into your browser/);
  assert.ok(result.text.includes(link));
  assert.match(result.html, /src="cid:igcse-logo"/);
  assert.match(result.html, /role="presentation"/);
  assert.match(result.html, /width:100%;max-width:560px/);
  assert.match(result.html, /background:#dfff58/);
  assert.doesNotMatch(result.text, /<table|<a |<br>/);
});

test("resends use the editable resend subject and always retain the fixed expiry and link", () => {
  const template = { ...defaultSignupEmailTemplate(), resendSubject: "Your new verification email",
    message: "A different editable message", footer: "A short footer" };
  const result = renderSignupEmail(template, { ...options, resend: true });
  assert.equal(result.subject, "Your new verification email");
  for (const content of [result.text, result.html]) {
    assert.match(content, /A different editable message/);
    assert.match(content, /expires in 24 hours/);
    assert.match(content, /request another verification email/);
  }
  assert.ok(result.text.includes(link));
});

test("saved content and customer names remain text, with safe one-pass personalisation", () => {
  const template = { ...defaultSignupEmailTemplate(), greeting: "<img src=x onerror=alert(1)> {name}",
    message: 'Text & <script>bad()</script>\n"Quoted"\n\nNext paragraph', footer: "{name} <b>footer</b>" };
  const result = renderSignupEmail(template, { ...options, name: '<svg onload="bad()">{name} & Parent' });
  assert.doesNotMatch(result.html, /<script>|<svg |<img src=x|<b>footer/);
  assert.match(result.html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(result.html, /&lt;svg onload=&quot;bad\(\)&quot;&gt;\{name\} &amp; Parent/);
  assert.match(result.html, /&quot;Quoted&quot;<br><br>Next paragraph/);
  assert.ok(result.text.includes('<svg onload="bad()">{name} & Parent'));
});

test("verification links reject executable, remote HTTP, credential-bearing and oversized addresses", () => {
  for (const verificationUrl of ["javascript:alert(1)", "data:text/html,bad", "http://example.test/verify",
    "https://user:password@example.test/verify", "https://example.test/\r\nHeader:bad", "x".repeat(4097),
    null, {}, "not a URL"]) {
    assert.throws(() => renderSignupEmail(defaultSignupEmailTemplate(), { ...options, verificationUrl }),
      (error) => error.statusCode === 400 && error.field === "verificationUrl");
  }
  for (const verificationUrl of ["http://127.0.0.1:4173/#/verify-email?token=local",
    "http://localhost:4173/#/verify-email?token=local", "http://[::1]:4173/#/verify-email?token=local"]) {
    assert.ok(renderSignupEmail(defaultSignupEmailTemplate(), { ...options, verificationUrl }).text.includes(verificationUrl));
  }
});

test("preview cannot leak or use a real verification URL and has a nonclickable sample button", () => {
  const result = renderSignupEmail(defaultSignupEmailTemplate(), {
    ...options, preview: true, logoUrl: "/assets/igcse-logo.png",
  });
  for (const content of [result.html, result.text]) {
    assert.match(content, /SAMPLE — PREVIEW ONLY/);
    assert.match(content, /cannot verify an account/);
    assert.ok(!content.includes("fixture-token"));
    assert.ok(!content.includes(link));
  }
  assert.match(result.html, /<span style="[^"]+">Verify my email<\/span>/);
  assert.doesNotMatch(result.html, /href="https?:/);
  assert.match(result.html, /src="\/assets\/igcse-logo\.png"/);
  // A preview does not need a URL at all, even when an untrusted caller supplies one.
  assert.equal(renderSignupEmail(defaultSignupEmailTemplate(), { preview: true, verificationUrl: "javascript:bad()" }).subject,
    defaultSignupEmailTemplate().subject);
});

test("unsafe logo sources are rejected and customer control characters never reach rendered text", () => {
  for (const logoUrl of ["javascript:alert(1)", "//example.test/logo.png", "http://example.test/logo.png",
    "cid:other-attachment", 'https://example.test/\n" onerror="bad()']) {
    assert.throws(() => renderSignupEmail(defaultSignupEmailTemplate(), { ...options, logoUrl }),
      (error) => error.statusCode === 400 && error.field === "logoUrl");
  }
  const result = renderSignupEmail(defaultSignupEmailTemplate(), { ...options, name: "QA\r\nParent\u0000Name" });
  assert.match(result.text, /Hi QA  Parent Name,/);
  assert.doesNotMatch(result.text, /\u0000|\r/);
});

test("Google welcome emails use their own editable content and library URL without verification instructions", () => {
  const websiteUrl = "https://library.example.test/#/dashboard?source=welcome&via=google";
  const template = { ...defaultSignupEmailTemplate(), googleSubject: "Your library is ready",
    googleMessage: "Welcome {name}!\nYour Google email is already verified.",
    googleButtonLabel: "Visit my materials" };
  const result = renderSignupEmail(template, {
    ...options, mode: "google-welcome", websiteUrl, resend: true,
  });
  assert.equal(result.subject, template.googleSubject);
  for (const content of [result.html, result.text]) {
    assert.match(content, /Hi QA Parent,/);
    assert.match(content, /Welcome QA Parent!/);
    assert.match(content, /already verified/);
    assert.match(content, /Visit my materials/);
    assert.match(content, /hello@igcselibrary\.com/);
    assert.doesNotMatch(content, /Verify my email|verify your email|before making your first purchase|verification|expires|24 hours|fixture-token|resend/i);
  }
  assert.ok(result.text.includes(websiteUrl));
  assert.match(result.html, /href="https:\/\/library\.example\.test\/#\/dashboard\?source=welcome&amp;via=google"/);
  assert.match(result.html, /src="cid:igcse-logo"/);
  assert.match(result.html, /background:#dfff58/);
  assert.doesNotMatch(result.text, /<table|<a |<br>/);
  // Google fields do not alter the existing verification message or subject.
  const verification = renderSignupEmail(template, options);
  assert.equal(verification.subject, template.subject);
  assert.match(verification.text, /Verify my email/);
  assert.match(verification.text, /expires in 24 hours/);
  assert.doesNotMatch(verification.text, /Visit my materials|Welcome QA Parent!/);
});

test("Google welcome mode accepts legacy templates and safely escapes its editable fields and customer name", () => {
  const template = { ...defaultSignupEmailTemplate(), googleSubject: "<b>Welcome & hello</b>",
    googleMessage: '<script>bad()</script>\nHi {name},\n"Welcome" & enjoy',
    googleButtonLabel: '<img src=x onerror="bad()">', footer: "<b>{name}</b>" };
  const result = renderSignupEmail(template, {
    mode: "google-welcome", name: '<svg onload="bad()">{name}', websiteUrl: "https://library.example.test/#/dashboard",
  });
  assert.doesNotMatch(result.html, /<script>|<svg |<img src=x|<b>/);
  assert.match(result.html, /<title>&lt;b&gt;Welcome &amp; hello&lt;\/b&gt;<\/title>/);
  assert.match(result.html, /&lt;script&gt;bad\(\)&lt;\/script&gt;<br>Hi &lt;svg onload=&quot;bad\(\)&quot;&gt;\{name\}/);
  assert.match(result.html, /&lt;img src=x onerror=&quot;bad\(\)&quot;&gt;/);
  assert.ok(result.text.includes('<script>bad()</script>\nHi <svg onload="bad()">{name},'));
  const legacy = defaultSignupEmailTemplate();
  for (const field of ["googleSubject", "googleMessage", "googleButtonLabel"]) delete legacy[field];
  const fallback = renderSignupEmail(legacy, {
    mode: "google-welcome", name: "Parent", websiteUrl: "https://library.example.test/#/dashboard",
  });
  assert.equal(fallback.subject, "Welcome to IGCSE Library");
  assert.match(fallback.text, /Open My Library/);
});

test("Google welcome previews are inactive samples with no real URLs or verification guidance", () => {
  const result = renderSignupEmail(defaultSignupEmailTemplate(), {
    ...options, mode: "google-welcome", preview: true,
    websiteUrl: "https://library.example.test/#/dashboard?private=real-link", logoUrl: "/assets/igcse-logo.png",
  });
  for (const content of [result.text, result.html]) {
    assert.match(content, /SAMPLE — PREVIEW ONLY/);
    assert.match(content, /This preview does not open your library/);
    assert.doesNotMatch(content, /fixture-token|private=real-link|verification|expires|24 hours|Verify my email/i);
  }
  assert.match(result.html, /<span style="[^"]+">Open My Library<\/span>/);
  assert.doesNotMatch(result.html, /href="https?:/);
  assert.match(result.html, /src="\/assets\/igcse-logo\.png"/);
  assert.equal(renderSignupEmail(defaultSignupEmailTemplate(), {
    mode: "google-welcome", preview: true, websiteUrl: "javascript:bad()",
  }).subject, "Welcome to IGCSE Library");
});

test("Google welcome URLs receive the same safety checks and unsupported email modes are rejected", () => {
  for (const websiteUrl of ["javascript:alert(1)", "data:text/html,bad", "http://example.test/library",
    "https://user:password@example.test/library", "https://example.test/\r\nHeader:bad", "x".repeat(4097),
    null, {}, undefined, "not a URL"]) {
    assert.throws(() => renderSignupEmail(defaultSignupEmailTemplate(), {
      ...options, mode: "google-welcome", websiteUrl,
    }), (error) => error.statusCode === 400 && error.field === "websiteUrl");
  }
  for (const websiteUrl of ["http://127.0.0.1:4173/#/dashboard",
    "http://localhost:4173/#/dashboard", "http://[::1]:4173/#/dashboard"]) {
    assert.ok(renderSignupEmail(defaultSignupEmailTemplate(), {
      mode: "google-welcome", websiteUrl,
    }).text.includes(websiteUrl));
  }
  for (const mode of ["other", "", null, false, {}, []]) {
    assert.throws(() => renderSignupEmail(defaultSignupEmailTemplate(), {
      ...options, mode,
    }), (error) => error.statusCode === 400 && error.field === "mode");
  }
});
