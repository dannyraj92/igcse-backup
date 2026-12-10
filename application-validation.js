(function exposeApplicationValidation() {
  const SUBJECTS = Object.freeze(["Mathematics", "Additional Mathematics", "Physics", "Science"]);
  const YEARS = Object.freeze(["Year 7", "Year 8", "Year 9", "Year 10", "Year 11"]);
  const TEXT_FIELDS = [
    ["name", "your full name", 100],
    ["email", "your email address", 254],
    ["mobileNumber", "your phone number", 30],
    ["qualifications", "your qualifications", 5000],
    ["experience", "your teaching experience", 5000],
  ];

  function validEmail(email) {
    const parts = email.split("@");
    if (parts.length !== 2 || email.length > 254) return false;
    const [local, domain] = parts;
    if (!local || local.length > 64 ||
        !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)) {
      return false;
    }
    const labels = domain.split(".");
    return labels.length >= 2 && domain.length <= 253 &&
      labels.every((label) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label)) &&
      /[A-Za-z]/.test(labels.at(-1));
  }

  function validPhone(number) {
    if (!/^\+?\d[\d ()-]*\d$/.test(number)) return false;
    const digits = number.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || /^(\d)\1+$/.test(digits) ||
        number.startsWith("+0")) return false;
    // Permit ordinary spacing, hyphens and balanced digit-only area-code brackets.
    return !/[()]/.test(number.replace(/\(\s*\d[\d ]*\)/g, ""));
  }

  function validateApplicationFields(input) {
    const body = input && typeof input === "object" && !Array.isArray(input) ? input : {};
    const values = {};
    const errors = [];
    const error = (field, message) => errors.push({ field, message });
    for (const [field, label, maximum] of TEXT_FIELDS) {
      const value = typeof body[field] === "string" ? body[field].trim() : "";
      values[field] = value;
      if (!value) error(field, `Enter ${label}.`);
      else if (value.length > maximum) error(field, `Keep ${label} within ${maximum} characters.`);
    }
    const hasTextError = (field) => errors.some((item) => item.field === field);
    if (!hasTextError("name") && (!/\p{L}/u.test(values.name) || /[\x00-\x1f\x7f]/.test(values.name))) {
      error("name", "Enter your full name using letters, not just numbers or symbols.");
    }
    values.email = values.email.toLowerCase();
    if (!hasTextError("email") && !validEmail(values.email)) {
      error("email", "Enter a valid email address, such as name@example.com.");
    }
    if (!hasTextError("mobileNumber") && !validPhone(values.mobileNumber)) {
      error("mobileNumber", "Enter a phone number with 7–15 digits, such as +60 12 345 6789. Use + only at the start.");
    }
    for (const [field, allowed, label] of [
      ["subjects", SUBJECTS, "subject"],
      ["yearGroups", YEARS, "year group"],
    ]) {
      const selected = body[field];
      if (!Array.isArray(selected) || !selected.length) {
        error(field, `Choose at least one ${label}.`);
        values[field] = [];
      } else if (selected.length > allowed.length || selected.some((item) => !allowed.includes(item)) ||
          new Set(selected).size !== selected.length) {
        error(field, `Choose only the listed ${label}s, without duplicates.`);
        values[field] = [];
      } else {
        values[field] = allowed.filter((item) => selected.includes(item));
      }
    }
    values.consent = body.consent === true;
    if (!values.consent) {
      error("consent", "Confirm that we can use these details to review your application.");
    }
    return { values, errors };
  }

  const validation = Object.freeze({ SUBJECTS, YEARS, validEmail, validPhone, validateApplicationFields });
  if (typeof module !== "undefined" && module.exports) module.exports = validation;
  else window.TutorApplicationValidation = validation;
})();
