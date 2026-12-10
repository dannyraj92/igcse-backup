const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("material action buttons share a wrapping layout with a gap", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} },
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { materialList };`, sandbox);
  const material = { id: 12, title: "Practice", subject: "Mathematics", year: "Year 7", published: true };
  const uploaded = sandbox.module.exports.materialList({
    resources: [{ ...material, storedFile: "private.pdf", fileName: "Practice.pdf", pageCount: 3 }],
  });
  assert.match(uploaded, /class="material-row-actions"><button[^>]+data-action="edit-material"[^>]+data-resource="12">Edit<\/button><button[^>]+data-action="remove-material-pdf"[^>]+data-resource="12">Remove PDF<\/button><\/div>/);
  const empty = sandbox.module.exports.materialList({ resources: [material] });
  assert.match(empty, /PDF not uploaded/);
  assert.doesNotMatch(empty, /data-action="remove-material-pdf"/);

  const css = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  const layout = css.match(/\.material-row-actions\s*\{([^}]+)\}/)?.[1] || "";
  assert.match(layout, /display:\s*flex/);
  assert.match(layout, /flex-wrap:\s*wrap/);
  assert.match(layout, /gap:\s*10px/);
});
