const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class Element {
  constructor() {
    this.events = {};
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.value = "1";
    this.clientWidth = 800;
    this.clientHeight = 400;
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.className = "";
    this.classList = { add: (name) => { this.className += ` ${name}`; }, toggle() {} };
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.events[name] = callback; }
  removeEventListener(name) { delete this.events[name]; }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  querySelector(selector) {
    for (const child of this.children) {
      if ((selector === "img" && child.isImage) ||
          (selector.startsWith(".") && child.className.split(" ").includes(selector.slice(1)))) return child;
      const nested = child.querySelector?.(selector);
      if (nested) return nested;
    }
    return null;
  }
  getBoundingClientRect() { return { top: this.dataset.pageNumber ? (Number(this.dataset.pageNumber) - 1) * 1100 + 12 : 0 }; }
  scrollTo(options) { this.scrollTop = options.top; this.scrollLeft = options.left; }
}

async function viewerFixture({ mode = "sample", count = 4, subscriptionsEnabled = true, individualPurchaseAvailable = false } = {}) {
  const selectors = [".pdf-page-frame", "#pdf-viewer-status", "#pdf-page-number", ".pdf-print-stack",
    "#pdf-page-total", "#pdf-zoom-level", ".document-stage", "#pdf-accessible-text"];
  const elements = new Map(selectors.map((selector) => [selector, new Element()]));
  const buttons = ["previous", "next", "zoom-in", "zoom-out", "fit", "print"].map((action) => {
    const button = new Element();
    button.dataset.pdfAction = action;
    return button;
  });
  const root = new Element();
  root.querySelector = (selector) => elements.get(selector);
  root.querySelectorAll = () => buttons;
  const calls = [];
  const lost = [];
  let prints = 0;
  let changed = false;
  let observer;
  let activeRequests = 0;
  let maxRequests = 0;
  let failPage = 0;
  const source = fs.readFileSync(path.join(__dirname, "..", "pdf-viewer.js"), "utf8").replace("export async function", "async function");
  const sandbox = {
    module: { exports: {} }, AbortController,
    Image: class extends Element { constructor() { super(); this.isImage = true; } async decode() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class {
      constructor(callback, options) { this.callback = callback; this.options = options; this.observed = []; observer = this; }
      observe(element) { this.observed.push(element); }
      disconnect() { this.observed = []; }
    },
    document: { createElement: () => new Element() },
    window: { addEventListener() {}, removeEventListener() {}, print() { prints++; } },
    fetch: async (route) => {
      calls.push(route);
      const page = Number(route.match(/pages\/(\d+)$/)?.[1]);
      if (page) {
        activeRequests++;
        maxRequests = Math.max(maxRequests, activeRequests);
        await new Promise((resolve) => setImmediate(resolve));
        activeRequests--;
      }
      if (page && failPage === page) {
        failPage = 0;
        return { ok: false, status: 429, json: async () => ({ error: "The PDF viewer is busy. Please try again shortly." }) };
      }
      const accessMode = changed ? "sample" : mode;
      const visibleFraction = accessMode === "full" || page === 1 ? 1 : page === 2 ? 0.5 : 0;
      return { ok: true, status: 200, json: async () => ({
        accessMode, pageCount: count, previewPolicy: accessMode === "sample" ? "first-page-and-half" : null,
        pageNumber: page || undefined, width: 1500, height: 2200, contentHeight: 2100, visibleFraction,
        image: `data:image/png;base64,test-page-${page}`,
        text: visibleFraction ? `Actual PDF page ${page}, visible text only` : "", landscape: false,
      }) };
    },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { createPdfViewer };`, sandbox);
  const controller = await sandbox.module.exports.createPdfViewer({
    root, resourceId: 10,
    initialMetadata: { accessMode: mode, pageCount: count, previewPolicy: mode === "sample" ? "first-page-and-half" : null,
      subscriptionsEnabled, individualPurchaseAvailable },
    onAccessLost: (message) => { lost.push(message); },
  });
  const click = (action, number) => root.events.click({
    target: { closest: () => number ? { dataset: { pdfAction: action, pageNumber: String(number) } }
      : buttons.find((button) => button.dataset.pdfAction === action) },
  });
  const jump = async (number) => {
    elements.get("#pdf-page-number").value = String(number);
    await elements.get("#pdf-page-number").events.change();
  };
  const observe = (numbers) => observer.callback(observer.observed.map((target) => ({
    target, isIntersecting: numbers.includes(Number(target.dataset.pageNumber)),
  })));
  async function settle() { for (let index = 0; index < count + 2; index++) await new Promise((resolve) => setImmediate(resolve)); }
  return { controller, root, elements, buttons, calls, click, jump, observe, settle, lost,
    observer: () => observer, maxRequests: () => maxRequests, prints: () => prints,
    failNextPage: (number) => { failPage = number; }, changeAccess: () => { changed = true; } };
}

test("sample viewer scrolls and navigates every page with a subscription message from page two", async () => {
  const f = await viewerFixture();
  assert.equal(f.elements.get("#pdf-page-total").textContent, "of 4");
  assert.equal(f.elements.get("#pdf-page-number").max, 4);
  const cards = f.elements.get(".pdf-page-frame").children;
  assert.equal(cards.length, 4);
  assert.equal(cards[0].querySelector(".pdf-locked-message"), null);
  await f.click("next");
  assert.equal(f.elements.get("#pdf-page-number").value, 2);
  const second = cards[1].querySelector(".pdf-scroll-sheet");
  assert.match(second.querySelector("img").alt, /Top half readable/);
  assert.equal(second.querySelector(".pdf-locked-message").children[0].textContent, "Subscribe to view the whole document");
  assert.equal(second.querySelector(".pdf-locked-message").children[1].href, "#/pricing");
  assert.equal(second.querySelector(".pdf-locked-message").children[1].dataset.action, "close-modal");
  assert.ok(Number.parseFloat(second.querySelector(".pdf-locked-overlay").style.top) < 50);
  await f.jump(4);
  assert.equal(f.elements.get("#pdf-page-number").value, 4);
  assert.match(cards[3].querySelector("img").alt, /Blurred/);
  assert.equal(f.elements.get("#pdf-accessible-text").textContent, "Subscribe to view the whole document.");
  assert.equal(f.buttons.find((button) => button.dataset.pdfAction === "next").disabled, true);
  await f.jump(5);
  assert.equal(f.calls.some((route) => route.endsWith("/pages/5")), false);
  assert.match(f.elements.get("#pdf-viewer-status").textContent, /1 to 4/);
  await f.click("zoom-in");
  assert.equal(f.elements.get("#pdf-zoom-level").textContent, "125%");
  assert.equal(f.elements.get(".pdf-page-frame").style.width, "965px");
  f.controller.dispose();
});

test("individual-only previews offer a purchase instead of a subscription and never expose locked text", async () => {
  const f = await viewerFixture({ subscriptionsEnabled: false, individualPurchaseAvailable: true });
  await f.jump(3);
  const sheet = f.elements.get(".pdf-page-frame").children[2].querySelector(".pdf-scroll-sheet");
  const message = sheet.querySelector(".pdf-locked-message");
  assert.equal(message.children[0].textContent, "Purchase to view the whole document");
  assert.equal(message.children[1].textContent, "Buy material");
  assert.equal(message.children[1].href, "#/chapters");
  assert.doesNotMatch(f.elements.get("#pdf-accessible-text").textContent, /Subscribe|Actual PDF page/);
  f.controller.dispose();
});

test("unpriced samples do not promise an unavailable purchase when subscriptions are paused", async () => {
  const f = await viewerFixture({ subscriptionsEnabled: false });
  await f.jump(2);
  const sheet = f.elements.get(".pdf-page-frame").children[1].querySelector(".pdf-scroll-sheet");
  const message = sheet.querySelector(".pdf-locked-message");
  assert.equal(message.children[0].textContent, "This material is not available for purchase yet");
  assert.equal(message.children[1].textContent, "Browse materials");
  f.controller.dispose();
});

test("continuous scrolling lazy-loads visible pages serially and updates page navigation", async () => {
  const f = await viewerFixture({ count: 10 });
  assert.equal(f.calls.filter((route) => /\/pages\//.test(route)).length, 1);
  assert.equal(f.observer().observed.length, 10);
  f.observe([3, 4]);
  await f.settle();
  assert.equal(f.calls.some((route) => route.endsWith("/pages/3")), true);
  assert.equal(f.calls.some((route) => route.endsWith("/pages/4")), true);
  assert.equal(f.calls.some((route) => route.endsWith("/pages/10")), false);
  assert.equal(f.maxRequests(), 1);
  assert.equal(f.elements.get("#pdf-page-number").value, 3);
  assert.equal(f.elements.get("#pdf-accessible-text").textContent, "Subscribe to view the whole document.");
  f.controller.dispose();
  assert.equal(f.observer().observed.length, 0);
});

test("sample printing stops after the redacted second page; full-access printing includes every page", async () => {
  for (const mode of ["sample", "full"]) {
    const f = await viewerFixture({ mode, count: 4 });
    await f.click("print");
    const printCount = mode === "sample" ? 2 : 4;
    assert.equal(f.elements.get(".pdf-print-stack").children.length, printCount);
    assert.equal(f.prints(), 1);
    const pageCalls = f.calls.filter((route) => /\/pages\//.test(route));
    assert.equal(pageCalls.length, printCount + 1);
    if (mode === "sample") {
      assert.equal(f.calls.some((route) => route.endsWith("/pages/3")), false);
      assert.match(f.elements.get(".pdf-print-stack").children[1].children[0].alt, /bottom half blurred/);
    }
    assert.equal(f.lost.length, 0);
    f.controller.dispose();
    assert.equal(f.elements.get(".pdf-print-stack").children.length, 0);
  }
});

test("one-page samples print once and do not create a locked second page", async () => {
  const f = await viewerFixture({ count: 1 });
  assert.equal(f.elements.get(".pdf-page-frame").children.length, 1);
  assert.equal(f.elements.get(".pdf-page-frame").querySelector(".pdf-locked-message"), null);
  await f.click("print");
  assert.equal(f.elements.get(".pdf-print-stack").children.length, 1);
  assert.equal(f.calls.some((route) => route.endsWith("/pages/2")), false);
  f.controller.dispose();
});

test("an access downgrade clears prepared print pages and never opens the print dialog", async () => {
  const f = await viewerFixture({ mode: "full", count: 4 });
  f.changeAccess();
  await f.click("print");
  assert.equal(f.prints(), 0);
  assert.equal(f.elements.get(".pdf-print-stack").children.length, 0);
  assert.equal(f.lost.length, 1);
  assert.match(f.lost[0], /access has changed/);
  f.controller.dispose();
});

test("long samples limit decoded images and refetch evicted pages without losing scroll slots", async () => {
  const f = await viewerFixture({ count: 10 });
  for (let number = 2; number <= 10; number++) await f.jump(number);
  const cards = f.elements.get(".pdf-page-frame").children;
  assert.equal(cards.length, 10);
  assert.ok(cards.filter((card) => card.querySelector("img")).length <= 6);
  assert.equal(cards[0].querySelector("img"), null);
  await f.jump(1);
  assert.ok(cards[0].querySelector("img"));
  assert.equal(f.calls.filter((route) => route.endsWith("/pages/1")).length, 2);
  f.controller.dispose();
});

test("a busy page renderer offers a retry rather than exposing a blank locked page", async () => {
  const f = await viewerFixture();
  f.failNextPage(3);
  f.observe([3]);
  await f.settle();
  const card = f.elements.get(".pdf-page-frame").children[2];
  assert.equal(card.querySelector(".pdf-page-retry").textContent, "Retry loading page 3");
  assert.match(f.elements.get("#pdf-viewer-status").textContent, /busy/);
  await f.click("retry-page", 3);
  assert.ok(card.querySelector("img"));
  assert.equal(card.querySelector(".pdf-page-retry"), null);
  assert.equal(f.lost.length, 0);
  f.controller.dispose();
});

test("full and sample PDF viewers zoom in, zoom out and fit within the same limits", async () => {
  for (const mode of ["sample", "full"]) {
    const f = await viewerFixture({ mode });
    const width = () => mode === "sample" ? f.elements.get(".pdf-page-frame").style.width
      : f.elements.get(".pdf-page-frame").querySelector("img").style.width;
    assert.equal(width(), "772px");
    await f.click("zoom-in");
    assert.equal(width(), "965px");
    assert.equal(f.elements.get("#pdf-zoom-level").textContent, "125%");
    await f.click("zoom-out");
    assert.equal(width(), "772px");
    await f.click("zoom-out");
    assert.equal(width(), "579px");
    assert.equal(f.elements.get("#pdf-zoom-level").textContent, "75%");
    assert.equal(f.buttons.find((button) => button.dataset.pdfAction === "zoom-out").disabled, true);
    // Even a synthetic extra click cannot go beyond the limit.
    await f.click("zoom-out");
    assert.equal(width(), "579px");
    for (let index = 0; index < 12; index++) await f.click("zoom-in");
    assert.equal(width(), "2316px");
    assert.equal(f.elements.get("#pdf-zoom-level").textContent, "300%");
    assert.equal(f.buttons.find((button) => button.dataset.pdfAction === "zoom-in").disabled, true);
    await f.click("fit");
    assert.equal(width(), "772px");
    assert.equal(f.elements.get("#pdf-zoom-level").textContent, "100%");
    assert.equal(f.lost.length, 0);
    assert.equal(f.calls.filter((route) => /\/pages\//.test(route)).length, 1,
      "Zoom resizes the protected image; it must not request a different PDF or an unprotected page.");
    f.controller.dispose();
  }
});

test("zoom stays on the selected sample page and scales the entire scroll stack", async () => {
  const f = await viewerFixture({ count: 8 });
  await f.jump(6);
  const stage = f.elements.get(".document-stage");
  const frame = f.elements.get(".pdf-page-frame");
  const sheet = frame.children[5].querySelector(".pdf-scroll-sheet");
  stage.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: 400 });
  sheet.getBoundingClientRect = () => {
    const width = Number.parseInt(frame.style.width);
    const height = width * 1.4;
    return { top: 5 * height - stage.scrollTop, left: 14 - stage.scrollLeft, width, height };
  };
  stage.scrollTop = 5 * 772 * 1.4 + 120;
  const before = sheet.getBoundingClientRect();
  const relativeY = (100 - before.top) / before.height;
  await f.click("zoom-in");
  const after = sheet.getBoundingClientRect();
  assert.ok(Math.abs(after.top + relativeY * after.height - 100) < 0.01);
  assert.equal(f.elements.get("#pdf-page-number").value, 6);
  assert.equal(frame.style.width, "965px");
  assert.match(f.elements.get("#pdf-accessible-text").textContent, /Subscribe/);
  assert.ok(sheet.querySelector(".pdf-locked-message"));
  f.controller.dispose();
});

test("zoom checks live access before resizing and cannot bypass an expired subscription", async () => {
  const f = await viewerFixture({ mode: "full" });
  f.changeAccess();
  await f.click("zoom-in");
  assert.equal(f.elements.get("#pdf-zoom-level").textContent, "100%");
  assert.equal(f.elements.get(".pdf-page-frame").querySelector("img").style.width, "772px");
  assert.equal(f.lost.length, 1);
  assert.match(f.lost[0], /access has changed/);
  f.controller.dispose();
});

test("zoom does not change sample print limits or printed image sizes", async () => {
  const f = await viewerFixture();
  for (let index = 0; index < 8; index++) await f.click("zoom-in");
  assert.equal(f.elements.get("#pdf-zoom-level").textContent, "300%");
  await f.click("print");
  const pages = f.elements.get(".pdf-print-stack").children;
  assert.equal(pages.length, 2);
  for (const page of pages) assert.equal(page.querySelector("img").style.width, undefined);
  assert.match(pages[1].querySelector("img").alt, /bottom half blurred/);
  assert.equal(f.calls.some((route) => route.endsWith("/pages/3")), false);
  f.controller.dispose();
});

test("all material viewers have labelled, keyboard-accessible zoom controls and print hides the zoom bar", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const viewer = source.slice(source.indexOf("async function openViewer("), source.indexOf("\nfunction openModal("));
  assert.match(viewer, /class="pdf-zoom-toolbar"/);
  assert.match(viewer, /role="group" aria-label="PDF zoom"/);
  for (const [action, text] of [["zoom-out", "Zoom out"], ["zoom-in", "Zoom in"], ["fit", "Fit page"]]) {
    assert.match(viewer, new RegExp(`<button type="button" data-pdf-action="${action}" aria-label="${text}"[^>]*>${text}</button>`));
  }
  assert.match(viewer, /id="pdf-zoom-level" aria-label="Zoom level" aria-live="polite"/);
  assert.doesNotMatch(source, /state\.zoom|viewer-text-size/);
  const styles = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  assert.match(styles, /\.pdf-viewer \.pdf-zoom-toolbar,/);
});
