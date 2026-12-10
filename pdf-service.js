const fs = require("node:fs");
const path = require("node:path");

const MAX_PDF_PAGES = 100;
const SAMPLE_PAGE_LIMIT = 2;
const SAMPLE_PREVIEW_POLICY = "first-page-and-half";
let pdfLibrary;
let logoWatermark;
const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });

function watermarkLogo() {
  logoWatermark ||= (async () => {
    const { createCanvas, loadImage } = require("@napi-rs/canvas");
    const image = await loadImage(path.join(__dirname, "assets", "igcse-logo.png"));
    const logo = createCanvas(image.width, image.height);
    const ctx = logo.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, logo.width, logo.height);
    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      if (!pixels.data[offset + 3]) continue;
      // The header logo's cream becomes purple on white paper; keep its gold.
      const colour = pixels.data[offset + 2] < pixels.data[offset] * 0.7
        ? [218, 180, 72] : [128, 88, 179];
      pixels.data[offset] = colour[0];
      pixels.data[offset + 1] = colour[1];
      pixels.data[offset + 2] = colour[2];
    }
    ctx.putImageData(pixels, 0, 0);
    return logo;
  })();
  return logoWatermark;
}

async function drawLogoWatermark(ctx, width, pageHeight) {
  const logo = await watermarkLogo();
  const scale = Math.min(width * 0.66 / logo.width, pageHeight * 0.38 / logo.height);
  const logoWidth = logo.width * scale;
  const logoHeight = logo.height * scale;
  ctx.save();
  try {
    ctx.globalAlpha = 0.1;
    ctx.drawImage(logo, (width - logoWidth) / 2, (pageHeight - logoHeight) / 2, logoWidth, logoHeight);
  } finally {
    ctx.restore();
  }
}

function readableFraction(pageNumber, preview) {
  return !preview || pageNumber === 1 ? 1 : pageNumber === SAMPLE_PAGE_LIMIT ? 0.5 : 0;
}

function obscurePageRegion(factory, surface, top, height) {
  // Destroy fine detail on the server. CSS blur would leave the readable pixels
  // in the browser. Downsampling is deliberately far below readable resolution.
  const tiny = factory.create(8, Math.max(1, Math.round(8 * height / surface.canvas.width)));
  const obscured = factory.create(surface.canvas.width, height);
  try {
    tiny.context.drawImage(surface.canvas, 0, top, surface.canvas.width, height,
      0, 0, tiny.canvas.width, tiny.canvas.height);
    const ctx = obscured.context;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, obscured.canvas.width, height);
    ctx.filter = `blur(${Math.max(24, Math.round(surface.canvas.width / 24))}px)`;
    ctx.drawImage(tiny.canvas, 0, 0, obscured.canvas.width, height);
    ctx.filter = "none";
    ctx.fillStyle = "rgba(245, 241, 250, 0.7)";
    ctx.fillRect(0, 0, obscured.canvas.width, height);
    surface.context.drawImage(obscured.canvas, 0, top);
  } finally {
    factory.destroy(tiny);
    factory.destroy(obscured);
  }
}

function visiblePageText(text, viewport, cutoff) {
  return text.items.filter((item) => {
    if (!item.str || !item.transform) return false;
    const [a, b, c, d, e, f] = viewport.transform;
    const [ia, ib, ic, id, ix, iy] = item.transform;
    const baselineY = b * ix + d * iy + f;
    const angle = Math.atan2(b * ia + d * ib, a * ia + c * ib);
    const fontHeight = Math.hypot(a * ic + c * id, b * ic + d * id);
    // Use a conservative box (also for rotated pages). A line crossing the
    // sample boundary must not leak through the screen-reader text response.
    const maxY = baselineY + Math.abs((item.width || 0) * viewport.scale * Math.sin(angle)) + fontHeight * 2;
    return Number.isFinite(maxY) && maxY < cutoff;
  }).map((item) => item.str).join(" ");
}

async function withDocument(bytes, callback) {
  pdfLibrary ||= import("pdfjs-dist/legacy/build/pdf.mjs");
  const { getDocument } = await pdfLibrary;
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    enableXfa: false,
    standardFontDataUrl: `${path.join(__dirname, "node_modules/pdfjs-dist/standard_fonts")}${path.sep}`,
    cMapUrl: `${path.join(__dirname, "node_modules/pdfjs-dist/cmaps")}${path.sep}`,
    cMapPacked: true,
    wasmUrl: `${path.join(__dirname, "node_modules/pdfjs-dist/wasm")}${path.sep}`,
    maxImageSize: 16000000,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    if (!document.numPages || document.numPages > MAX_PDF_PAGES) {
      throw fail(`Upload a PDF with 1–${MAX_PDF_PAGES} pages.`);
    }
    return await callback(document);
  } catch (error) {
    if (error.statusCode) throw error;
    throw fail(error.name === "PasswordException"
      ? "Password-protected PDFs are not supported. Upload an unlocked PDF."
      : "This PDF could not be read. Upload a valid, unlocked PDF.");
  } finally {
    await task.destroy();
  }
}

async function validatePdfUpload(body) {
  if (!body.fileData) return null;
  const match = typeof body.fileData === "string" &&
    body.fileData.match(/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw fail("Upload a valid PDF file.");
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length > 8 * 1024 * 1024) {
    throw Object.assign(new Error("The PDF must be 8 MB or smaller."), { statusCode: 413 });
  }
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw fail("Upload a valid PDF file.");
  const pageCount = await withDocument(bytes, (document) => document.numPages);
  return { bytes, pageCount };
}

function privatePdfPath(storagePath, resource) {
  const filename = resource.storedFile;
  if (!filename || path.basename(filename) !== filename ||
      !/^[a-zA-Z0-9_-]+\.pdf$/.test(filename)) {
    throw Object.assign(new Error("This material does not have a readable PDF yet."), { statusCode: 404 });
  }
  const resolved = path.join(storagePath, filename);
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false });
  if (!stat || !stat.isFile() || stat.isSymbolicLink()) {
    throw Object.assign(new Error("The PDF is unavailable. Contact the library."), { statusCode: 404 });
  }
  if (stat.size > 8 * 1024 * 1024) throw fail("This PDF exceeds the supported file size.");
  return resolved;
}

async function pdfPageCount(storagePath, resource) {
  return withDocument(fs.readFileSync(privatePdfPath(storagePath, resource)), (document) => document.numPages);
}

async function renderPdfPage(storagePath, resource, pageNumber, email, { preview = false } = {}) {
  const bytes = fs.readFileSync(privatePdfPath(storagePath, resource));
  return withDocument(bytes, async (document) => {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > document.numPages) {
      throw Object.assign(new Error("Choose a page within this PDF."), { statusCode: 404 });
    }
    const page = await document.getPage(pageNumber);
    const original = page.getViewport({ scale: 1 });
    if (!Number.isFinite(original.width * original.height) || original.width < 36 || original.height < 36 ||
        original.width > 14400 || original.height > 14400) {
      throw fail("This PDF page has invalid dimensions.");
    }
    const scale = Math.min(2.5, 2000 / original.width, 2600 / original.height,
      Math.sqrt(4000000 / (original.width * original.height)));
    const viewport = page.getViewport({ scale });
    const width = Math.ceil(viewport.width);
    const pageHeight = Math.ceil(viewport.height);
    const visibleFraction = readableFraction(pageNumber, preview);
    const cutoff = Math.floor(pageHeight * visibleFraction);
    const fontSize = Math.max(14, Math.round(width / 60));
    const margin = Math.max(14, Math.round(width / 40));
    const license = email ? `Licensed to ${email}` : "Sample preview";
    const capacity = Math.max(12, Math.floor((width - margin * 2) / (fontSize * 0.65)));
    const lines = [];
    for (let start = 0; start < license.length; start += capacity) lines.push(license.slice(start, start + capacity));
    if (preview && email) lines.push("Sample preview");
    lines.push("Redistribution prohibited");
    const footerHeight = margin * 2 + lines.length * (fontSize + 6);
    const factory = document.canvasFactory;
    const surface = factory.create(width, pageHeight + footerHeight);
    try {
      await page.render({ canvasContext: surface.context, viewport, background: "#ffffff" }).promise;
      const ctx = surface.context;
      if (visibleFraction < 1) obscurePageRegion(factory, surface, cutoff, pageHeight - cutoff);
      // Both viewing and printing use these pixels. Never modify the source PDF.
      await drawLogoWatermark(ctx, width, pageHeight);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, pageHeight, width, footerHeight);
      ctx.fillStyle = "#ded7e8";
      ctx.fillRect(margin, pageHeight + 6, width - margin * 2, 1);
      ctx.fillStyle = "#51445f";
      ctx.font = `${fontSize}px sans-serif`;
      lines.forEach((line, index) => ctx.fillText(line, margin, pageHeight + margin + fontSize + index * (fontSize + 6)));
      const text = visibleFraction > 0 ? await page.getTextContent() : null;
      return {
        pageNumber, pageCount: document.numPages,
        width, height: pageHeight + footerHeight, contentHeight: pageHeight,
        visibleFraction,
        previewPolicy: preview ? SAMPLE_PREVIEW_POLICY : null,
        landscape: original.width > original.height,
        image: `data:image/png;base64,${surface.canvas.toBuffer("image/png").toString("base64")}`,
        text: !text ? "" : visibleFraction === 1 ? text.items.map((item) => item.str || "").join(" ")
          : visiblePageText(text, viewport, cutoff),
      };
    } finally {
      factory.destroy(surface);
      page.cleanup();
    }
  });
}

module.exports = {
  validatePdfUpload, pdfPageCount, renderPdfPage, privatePdfPath,
  MAX_PDF_PAGES, SAMPLE_PAGE_LIMIT, SAMPLE_PREVIEW_POLICY,
};
