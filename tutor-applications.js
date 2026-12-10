const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { validatePdfUpload } = require("./pdf-service");
const { SUBJECTS, YEARS, validateApplicationFields } = require("./application-validation");

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function normaliseApplication(body) {
  const { values, errors } = validateApplicationFields(body);
  if (errors.length) throw Object.assign(fail(errors[0].message), { field: errors[0].field });
  const { name, email, mobileNumber, qualifications, experience, subjects, yearGroups } = values;
  if (body.website) throw fail("The application could not be submitted.");
  return {
    name, email, mobileNumber, role: "Tutor",
    initials: name.split(/\s+/).map((word) => word[0]).filter(Boolean).slice(0, 2).join("").toUpperCase(),
    qualifications, experience, subjects, yearGroups,
    consentAt: new Date().toISOString(),
  };
}

function decodeFile(file, label, maximum) {
  if (!file || typeof file.name !== "string" || typeof file.data !== "string" ||
      file.name.length > 180 || !file.name.trim()) throw fail(`Upload your ${label}.`);
  const match = file.data.match(/^data:[a-zA-Z0-9.+/-]*;base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match || !match[1] || match[1].length > Math.ceil(maximum / 3) * 4 + 4) {
    throw fail(`Your ${label} is invalid or too large.`);
  }
  const bytes = Buffer.from(match[1], "base64");
  if (!bytes.length || bytes.length > maximum || bytes.toString("base64") !== match[1]) {
    throw fail(`Your ${label} is invalid or too large.`);
  }
  const name = file.name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g, "").trim();
  if (!name) throw fail(`Choose a file name for your ${label}.`);
  return { name, bytes, extension: path.extname(name).toLowerCase() };
}

function imageDimensions(bytes, extension) {
  if (extension === ".png" && bytes.length >= 24 &&
      bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      bytes.toString("ascii", 12, 16) === "IHDR") {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if ([".jpg", ".jpeg"].includes(extension) && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
        return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
      }
      offset += length;
    }
  }
  throw fail("Upload a readable JPG or PNG profile photo.");
}

async function validatePhoto(file) {
  const decoded = decodeFile(file, "profile photo (maximum 2 MB)", 2 * 1024 * 1024);
  const [width, height] = imageDimensions(decoded.bytes, decoded.extension);
  if (!width || !height || width > 6000 || height > 6000 || width * height > 12000000) {
    throw fail("Choose a photo no larger than 6000 pixels per side and 12 megapixels.");
  }
  // Re-encode raster images: do not retain uploaded metadata or serve active image formats.
  const { loadImage, createCanvas } = require("@napi-rs/canvas");
  try {
    const image = await loadImage(decoded.bytes);
    const scale = Math.min(1, 1200 / image.width, 1200 / image.height);
    const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)),
      Math.max(1, Math.round(image.height * scale)));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return { name: decoded.name, bytes: canvas.toBuffer("image/png"), extension: ".png", type: "image/png" };
  } catch {
    throw fail("This photo could not be read. Choose another JPG or PNG.");
  }
}

function validateDocx(bytes) {
  // Inspect a bounded ZIP directory without extracting applicant files.
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) { end = offset; break; }
  }
  if (end < 0 || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) {
    throw fail("Upload a valid, unencrypted DOCX document.");
  }
  const count = bytes.readUInt16LE(end + 10);
  const directorySize = bytes.readUInt32LE(end + 12);
  let offset = bytes.readUInt32LE(end + 16);
  if (!count || count > 500 || offset + directorySize !== end) {
    throw fail("This DOCX file is unsupported. Try exporting your CV as a PDF.");
  }
  const names = new Set();
  let expandedSize = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) throw fail("Upload a valid DOCX.");
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const expanded = bytes.readUInt32LE(offset + 24);
    const nameSize = bytes.readUInt16LE(offset + 28);
    const next = offset + 46 + nameSize + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    if (next > end || flags & 1 || ![0, 8].includes(method) || local + 30 > bytes.length ||
        bytes.readUInt32LE(local) !== 0x04034b50) throw fail("Upload a valid, unencrypted DOCX.");
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameSize);
    expandedSize += expanded;
    if (expandedSize > 25 * 1024 * 1024 || names.has(name) ||
        /(?:^|\/)\.\.(?:\/|$)|\\|^\//.test(name) || /vbaProject\.bin$/i.test(name)) {
      throw fail("This DOCX file is unsupported. Try exporting your CV as a PDF.");
    }
    names.add(name);
    if (["[Content_Types].xml", "word/document.xml"].includes(name)) {
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      if (start + compressed > offset || expanded > 2 * 1024 * 1024) throw fail("Upload a valid DOCX.");
      const payload = bytes.subarray(start, start + compressed);
      let xml;
      try {
        xml = method === 8 ? zlib.inflateRawSync(payload, { maxOutputLength: 2 * 1024 * 1024 }) : payload;
      } catch { throw fail("Upload a valid DOCX."); }
      if (xml.length !== expanded ||
          (name === "word/document.xml" ? !/<(?:\w+:)?document[\s>]/.test(xml.toString("utf8")) :
            !xml.includes(Buffer.from("wordprocessingml.document.main+xml")))) {
        throw fail("Upload a valid DOCX document without macros.");
      }
    }
    offset = next;
  }
  if (offset !== end || !names.has("[Content_Types].xml") || !names.has("word/document.xml")) {
    throw fail("Upload a Word DOCX document, not another ZIP file.");
  }
}

async function validateResume(file) {
  const decoded = decodeFile(file, "CV (maximum 5 MB)", 5 * 1024 * 1024);
  const types = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  if (!types[decoded.extension]) throw fail("Upload your CV as a PDF, DOC or DOCX.");
  if (decoded.extension === ".pdf") {
    await validatePdfUpload({ fileData: `data:application/pdf;base64,${decoded.bytes.toString("base64")}` });
  } else if (decoded.extension === ".doc") {
    // Legacy Word uses the OLE container. Require its WordDocument stream, not just its file suffix.
    if (!decoded.bytes.subarray(0, 8).equals(Buffer.from("d0cf11e0a1b11ae1", "hex")) ||
        !decoded.bytes.includes(Buffer.from("WordDocument", "utf16le"))) {
      throw fail("Upload a valid Word DOC document, or export your CV as a PDF.");
    }
  } else {
    validateDocx(decoded.bytes);
  }
  return { ...decoded, type: types[decoded.extension] };
}

function saveApplicationFiles(directory, photo, resume) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const written = [];
  const save = (file) => {
    const storedFile = `${crypto.randomUUID()}${file.extension}`;
    const target = path.join(directory, storedFile);
    fs.writeFileSync(target, file.bytes, { mode: 0o600, flag: "wx" });
    written.push(target);
    return { storedFile, name: file.name, type: file.type, size: file.bytes.length };
  };
  try { return { photo: photo ? save(photo) : null, resume: resume ? save(resume) : null }; }
  catch (error) { for (const target of written) fs.unlinkSync(target); throw error; }
}

function privateApplicationFile(directory, file) {
  if (!file || !/^[a-f0-9-]{36}\.(?:png|pdf|doc|docx)$/.test(file.storedFile)) {
    throw fail("Application file not found.", 404);
  }
  const target = path.join(directory, file.storedFile);
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.isSymbolicLink()) throw fail("Application file not found.", 404);
  return target;
}

module.exports = {
  SUBJECTS, YEARS, normaliseApplication, validatePhoto, validateResume,
  saveApplicationFiles, privateApplicationFile,
};
