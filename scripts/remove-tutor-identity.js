const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { loadEnvFile } = require("../config");

// One-time, targeted data cleanup. Never changes credentials or removes accounts.
function removeTutorIdentity(database, fullName) {
  const name = String(fullName || "").trim();
  if (name.split(/\s+/).length < 2) throw new Error("Supply the full name to remove.");
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const slug = name.toLowerCase().replace(/\s+/g, "-");
  const firstName = name.split(/\s+/)[0];
  const identity = new RegExp(`${escape(name)}|${escape(slug)}|\\b${escape(firstName)}\\b`, "gi");
  const containsIdentity = (value) => {
    identity.lastIndex = 0;
    return typeof value === "string" && identity.test(value);
  };
  const users = database.users || [];
  const credentials = users.map(({ id, email, hash, salt, role, stripeCustomerId }) =>
    ({ id, email, hash, salt, role, stripeCustomerId }));
  if (users.some((user) => containsIdentity(user.email))) {
    throw new Error("A login email contains this identity. Change it separately before cleanup.");
  }
  const retiredIds = new Set((database.tutors || [])
    .filter((tutor) => containsIdentity(tutor.name) || containsIdentity(tutor.id))
    .map((tutor) => tutor.id));
  const removedTutors = retiredIds.size;
  database.tutors = (database.tutors || []).filter((tutor) => !retiredIds.has(tutor.id));
  for (const user of users) {
    if (containsIdentity(user.name)) user.name = user.role === "admin" ? "Library Owner" : "Library Team";
    if (retiredIds.has(user.tutorId) || containsIdentity(user.tutorId)) delete user.tutorId;
  }
  for (const enquiry of database.enquiries || []) {
    if (retiredIds.has(enquiry.tutor) || containsIdentity(enquiry.tutor) ||
        containsIdentity(enquiry.tutorName)) {
      delete enquiry.tutor;
      delete enquiry.tutorName;
    }
  }
  if (containsIdentity(database.homepage?.intro)) {
    database.homepage.intro = "Worksheets, revision notes, original trial papers and tuition support—all organised in one focused library.";
  }
  delete database.tutorPage;
  const scrub = (value) => {
    if (typeof value === "string") return value.replace(identity, "Library team");
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item)]));
    }
    return value;
  };
  const cleaned = scrub(database);
  assert.deepEqual(cleaned.users.map(({ id, email, hash, salt, role, stripeCustomerId }) =>
    ({ id, email, hash, salt, role, stripeCustomerId })), credentials,
  "Cleanup must preserve all account credentials and access roles.");
  return { database: cleaned, removedTutors };
}

if (require.main === module) {
  if (process.env.NODE_ENV !== "test") loadEnvFile();
  const nameArgument = process.argv.find((argument) => argument.startsWith("--name="));
  if (!nameArgument) throw new Error("Supply --name with the full name to remove.");
  const fullName = nameArgument.slice("--name=".length);
  const dbPath = path.resolve(process.env.STAGING_DB_PATH ||
    path.join(__dirname, "..", "data", "staging-db.json"));
  // Include only this database and its existing local recovery copies.
  const directory = path.dirname(dbPath);
  const baseName = path.basename(dbPath);
  const candidates = fs.readdirSync(directory)
    .filter((file) => file === baseName || file.startsWith(`${baseName}.backup-`))
    .map((file) => path.join(directory, file));
  const prepared = candidates.map((file) => {
    const original = fs.readFileSync(file, "utf8");
    const result = removeTutorIdentity(JSON.parse(original), fullName);
    return { file, original, content: `${JSON.stringify(result.database, null, 2)}\n`, removedTutors: result.removedTutors };
  });
  for (const item of prepared) {
    if (fs.readFileSync(item.file, "utf8") !== item.original) {
      throw new Error("Staging data changed during cleanup. Stop the server and retry.");
    }
    if (item.original === item.content) continue;
    const temporary = `${item.file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, item.content, { mode: 0o600 });
    fs.renameSync(temporary, item.file);
    console.log(JSON.stringify({ file: path.basename(item.file), removedTutorRecords: item.removedTutors }));
  }
}

module.exports = { removeTutorIdentity };
