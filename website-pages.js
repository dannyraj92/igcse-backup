const { validEmail, validPhone } = require("./application-validation");

function defaultWebsitePages(subscriptionsEnabled = false) {
  return {
    about: {
      title: "Learning should feel organised, not overwhelming.",
      intro: "IGCSE Library brings focused resources and tuition support into one clear place for families.",
      sections: [
        { heading: "For Years 7–11", body: "KS3 materials build strong foundations. KS4 resources develop the knowledge and exam technique required for Cambridge IGCSE." },
        { heading: "Made for independent progress", body: "Every item is labelled by year, subject, topic and type so students can find what they need without searching through folders or message threads." },
      ],
    },
    contact: {
      title: "Questions are welcome.",
      intro: "Contact the team about plans, learning materials, billing or tuition.",
      email: "hello@igcselibrary.my", phone: "", hours: "Monday–Friday, 9am–5pm MYT",
      sections: [
        { heading: "Can I download the materials?", body: "The viewer has no download control and does not provide the original PDF. Customers with access can print watermarked pages for personal use. Your browser may still offer Save as PDF; redistribution is not permitted." },
        { heading: subscriptionsEnabled ? "Can I cancel?" : "Will I be charged again?",
          body: subscriptionsEnabled ? "Cancellation stops future subscription billing and access continues until the current paid period ends."
            : "Individual materials are one-time purchases, not recurring payments. If you already have a subscription, manage or cancel future renewals from your account." },
        { heading: "Does a tutor request confirm a lesson?", body: "No. The library will contact you to confirm subject coverage, availability and arrangements." },
      ],
    },
    policies: {
      title: "Policies and terms",
      intro: "Plain-language placeholders for the policies required before launch.",
      sections: [
        { heading: "Privacy policy", body: "Account, payment and enquiry information is used only to provide the requested services. Tutor application details, photos and CVs are stored privately for the owner to review and contact applicants. They are not published as public profiles. Production wording and retention arrangements must be reviewed and approved by the business." },
        { heading: "Payments, cancellation and refunds", body: "Individual materials use one-time payments. Existing subscribers may cancel future renewals from their account; subscription access continues until the paid period ends. Refund eligibility must be defined in the approved policy before launch." },
        { heading: "Terms of use", body: "Materials are licensed to the purchasing household for online viewing and personal printing. Copying, redistribution and access sharing are not permitted." },
      ],
    },
  };
}

function invalid(message, field = "") {
  return Object.assign(new Error(message), { statusCode: 400, field });
}

function objectWithKeys(value, allowed) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every((key) => allowed.includes(key));
}

function text(value, field, label, max, optional = false, multiline = false) {
  if (typeof value !== "string" || (!optional && !value.trim()) || value.trim().length > max ||
      (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/).test(value)) {
    throw invalid(`Enter ${label}, up to ${max} characters.`, field);
  }
  return value.trim();
}

function normaliseWebsitePage(page, body) {
  if (!["about", "contact", "policies"].includes(page)) {
    throw Object.assign(new Error("Website page not found."), { statusCode: 404 });
  }
  const allowed = ["title", "intro", "sections", ...(page === "contact" ? ["email", "phone", "hours"] : [])];
  if (!objectWithKeys(body, allowed)) throw invalid("Enter the page content.");
  const result = {
    title: text(body.title, "title", "a page heading", 140),
    intro: text(body.intro, "intro", "a page introduction", 1000, false, true),
  };
  if (!Array.isArray(body.sections) || body.sections.length > 20) {
    throw invalid("Use no more than 20 sections or questions.", "sections");
  }
  result.sections = body.sections.map((section, index) => {
    if (!objectWithKeys(section, ["heading", "body"])) {
      throw invalid("Enter a heading and text for each section.", `section-${index}-heading`);
    }
    return {
      heading: text(section.heading, `section-${index}-heading`, page === "contact" ? "a question" : "a section heading", 200),
      body: text(section.body, `section-${index}-body`, page === "contact" ? "an answer" : "section text", 10000, false, true),
    };
  });
  if (page === "contact") {
    result.email = text(body.email, "email", "a valid email address", 254).toLowerCase();
    result.phone = text(body.phone, "phone", "a phone number", 30, true);
    result.hours = text(body.hours, "hours", "your opening hours", 300, false, true);
    if (!validEmail(result.email)) throw invalid("Enter a valid email address, such as name@example.com.", "email");
    if (result.phone && !validPhone(result.phone)) {
      throw invalid("Enter a phone number with 7–15 digits, such as +60 12 345 6789.", "phone");
    }
  }
  return result;
}

function publicWebsitePages(database) {
  const defaults = defaultWebsitePages(database.subscriptionsEnabled === true);
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) =>
    [key, normaliseWebsitePage(key, database.websitePages?.[key] || fallback)]));
}

module.exports = { defaultWebsitePages, normaliseWebsitePage, publicWebsitePages };
