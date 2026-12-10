const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { renderPdfPage } = require("../pdf-service");
const { pdfFixture } = require("./helpers/pdf-fixture");

async function pagePixels(result) {
  const image = await loadImage(Buffer.from(result.image.split(",")[1], "base64"));
  const canvas = createCanvas(result.width, result.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, result.width, result.height).data;
}

function isPurple(r, g, b) {
  return r > 225 && g > 225 && b > 225 && b - r >= 3 && r - g >= 2;
}

function isGold(r, g, b) {
  return r > 225 && g > 225 && b > 225 && r - g >= 2 && g - b >= 6;
}

function countPixels(result, pixels, colour, top = 0, bottom = result.contentHeight) {
  let count = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = 0; x < result.width; x++) {
      const offset = (y * result.width + x) * 4;
      if (colour(pixels[offset], pixels[offset + 1], pixels[offset + 2])) count++;
    }
  }
  return count;
}

test("every full and sample page contains a faint centred purple-and-gold logo", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-logo-watermark-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const logoPath = path.join(__dirname, "..", "assets", "igcse-logo.png");
  const originalLogo = fs.readFileSync(logoPath);
  for (const rotation of [0, 90, 180, 270]) {
    const filename = `watermark-${rotation}.pdf`;
    const source = pdfFixture(3, { rotation });
    fs.writeFileSync(path.join(directory, filename), source, { mode: 0o600 });
    const resource = { storedFile: filename };
    for (const preview of [false, true]) {
      for (const pageNumber of [1, 2, 3]) {
        const result = await renderPdfPage(directory, resource, pageNumber, null, { preview });
        const pixels = await pagePixels(result);
        const purple = countPixels(result, pixels, isPurple);
        const gold = countPixels(result, pixels, isGold);
        assert.ok(purple > 3000, `Purple logo missing: rotation ${rotation}, preview ${preview}, page ${pageNumber}`);
        assert.ok(gold > 1000, `Gold logo missing: rotation ${rotation}, preview ${preview}, page ${pageNumber}`);
        // The sample's existing redaction is also pale purple. Gold uniquely
        // identifies the logo, even on fully obscured pages.
        const outside = countPixels(result, pixels, isGold, 0, Math.floor(result.contentHeight * 0.3)) +
          countPixels(result, pixels, isGold, Math.ceil(result.contentHeight * 0.7));
        assert.equal(outside, 0, "The logo must remain centred inside the PDF page, away from the footer.");
        assert.equal(result.visibleFraction, !preview || pageNumber === 1 ? 1 : pageNumber === 2 ? 0.5 : 0);
        if (preview && pageNumber === 3) assert.equal(result.text, "");
        if (preview && pageNumber === 2 && rotation === 0) assert.doesNotMatch(result.text, /Private answer|Boundary-adjacent/);
      }
    }
    assert.deepEqual(fs.readFileSync(path.join(directory, filename)), source, "Do not rewrite uploaded PDFs.");
  }
  assert.deepEqual(fs.readFileSync(logoPath), originalLogo, "Do not recolour the website's original logo asset.");
});

test("email and redistribution footer stays readable alongside the new logo", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-logo-licence-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "licence.pdf"), pdfFixture(1), { mode: 0o600 });
  const resource = { storedFile: "licence.pdf" };
  const first = await renderPdfPage(directory, resource, 1, "first@example.test");
  const second = await renderPdfPage(directory, resource, 1, "other@example.test");
  const firstPixels = await pagePixels(first);
  const secondPixels = await pagePixels(second);
  const contentEnd = first.width * first.contentHeight * 4;
  assert.deepEqual(firstPixels.subarray(0, contentEnd), secondPixels.subarray(0, contentEnd),
    "The shared logo must not change between customers.");
  assert.notDeepEqual(firstPixels.subarray(contentEnd), secondPixels.subarray(contentEnd),
    "Each customer's email must still appear in the footer.");
  let darkFooterPixels = 0;
  for (let offset = contentEnd; offset < firstPixels.length; offset += 4) {
    if (firstPixels[offset] < 150 && firstPixels[offset + 1] < 150 && firstPixels[offset + 2] < 150) darkFooterPixels++;
  }
  assert.ok(darkFooterPixels > 100, "Watermark opacity must not fade the licence footer.");
  const source = fs.readFileSync(path.join(__dirname, "..", "pdf-service.js"), "utf8");
  assert.match(source, /Redistribution prohibited/);
  assert.doesNotMatch(source, /Printing prohibited/);
});
