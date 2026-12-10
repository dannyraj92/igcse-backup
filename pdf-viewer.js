export async function createPdfViewer({ root, resourceId, onAccessLost, initialMetadata }) {
  let disposed = false;
  let pageNumber = 1;
  let zoom = 1;
  let busy = false;
  let printReady = false;
  const frame = root.querySelector(".pdf-page-frame");
  const status = root.querySelector("#pdf-viewer-status");
  const pageInput = root.querySelector("#pdf-page-number");
  const buttons = [...root.querySelectorAll("[data-pdf-action]")];
  const stack = root.querySelector(".pdf-print-stack");
  const stage = root.querySelector(".document-stage");
  const accessibleText = root.querySelector("#pdf-accessible-text");
  const abort = new AbortController();
  const samplePages = new Map();
  const visiblePages = new Set();
  let pageObserver;
  let renderQueue = Promise.resolve();
  let accessLost = false;
  let metadata;

  function loseAccess(message) {
    if (accessLost || disposed) return;
    accessLost = true;
    stack.replaceChildren();
    onAccessLost(message);
  }

  async function request(suffix) {
    if (disposed || accessLost) throw new Error("Close the viewer and open it again.");
    const response = await fetch(`/api/materials/${resourceId}/${suffix}`, {
      credentials: "same-origin", cache: "no-store", signal: abort.signal,
    });
    const body = await response.json();
    if (!response.ok) {
      if ([401, 403, 404, 409].includes(response.status)) loseAccess(body.error);
      throw new Error(body.error || "The PDF could not be loaded.");
    }
    if (metadata && (body.accessMode !== metadata.accessMode || body.pageCount !== metadata.pageCount ||
        body.previewPolicy !== metadata.previewPolicy)) {
      const message = "Your material access has changed. Reopen the viewer to see the available pages.";
      loseAccess(message);
      throw new Error(message);
    }
    return body;
  }
  metadata = initialMetadata || await request("viewer");
  const sample = metadata.accessMode === "sample";
  const subscriptions = metadata.subscriptionsEnabled === true;
  const purchasable = metadata.individualPurchaseAvailable === true;
  const unlockMessage = subscriptions ? purchasable ? "Subscribe or purchase to view the whole document" : "Subscribe to view the whole document"
    : purchasable ? "Purchase to view the whole document" : "This material is not available for purchase yet";
  const unlockHref = purchasable ? metadata.purchaseHref || "#/chapters" : subscriptions ? "#/pricing" : "#/chapters";
  const unlockAction = purchasable ? "Buy material" : subscriptions ? "View plans" : "Browse materials";
  const printPageCount = sample ? Math.min(2, metadata.pageCount) : metadata.pageCount;
  root.querySelector("#pdf-page-total").textContent = `of ${metadata.pageCount}`;
  pageInput.max = metadata.pageCount;

  function controls() {
    for (const button of buttons) {
      const action = button.dataset.pdfAction;
      button.disabled = busy ||
        (action === "previous" && pageNumber <= 1) ||
        (action === "next" && pageNumber >= metadata.pageCount) ||
        (action === "zoom-out" && zoom <= 0.75) ||
        (action === "zoom-in" && zoom >= 3);
    }
    pageInput.disabled = busy;
    pageInput.value = pageNumber;
    root.querySelector("#pdf-zoom-level").textContent = `${Math.round(zoom * 100)}%`;
  }

  function fitPage(preservePosition = false) {
    const anchor = sample ? samplePages.get(pageNumber)?.sheet : frame.querySelector("img");
    const before = preservePosition ? anchor?.getBoundingClientRect() : null;
    const bounds = before ? stage.getBoundingClientRect() : null;
    const point = bounds ? { x: bounds.left + stage.clientWidth / 2, y: bounds.top + Math.min(100, stage.clientHeight / 2) } : null;
    const relative = before?.width > 0 && before?.height > 0
      ? { x: (point.x - before.left) / before.width, y: (point.y - before.top) / before.height } : null;
    const fit = Math.max(100, Math.min(900, stage.clientWidth - 28));
    if (sample) {
      frame.style.width = `${Math.round(fit * zoom)}px`;
    } else {
      const image = frame.querySelector("img");
      if (image) image.style.width = `${Math.round(fit * zoom)}px`;
    }
    if (relative) {
      const after = anchor.getBoundingClientRect();
      stage.scrollTo({
        top: Math.max(0, stage.scrollTop + after.top + relative.y * after.height - point.y),
        left: Math.max(0, stage.scrollLeft + after.left + relative.x * after.width - point.x),
      });
    }
  }

  async function imageElement(result) {
    const image = new Image();
    image.src = result.image;
    const visibility = sample ? result.visibleFraction === 0 ? `Blurred. ${unlockMessage}.`
      : result.visibleFraction === 0.5 ? "Top half readable; bottom half blurred." : "Readable sample."
      : "Full document.";
    image.alt = `PDF page ${result.pageNumber} of ${result.pageCount}. ${visibility} ${sample ? "Sample preview" : "Customer licence"} watermark included.`;
    image.draggable = false;
    await image.decode();
    return image;
  }

  function lockedMessage(number) {
    const overlay = document.createElement("div");
    overlay.className = "pdf-locked-overlay";
    const message = document.createElement("div");
    message.className = "pdf-locked-message";
    const label = document.createElement("p");
    label.textContent = unlockMessage;
    const link = document.createElement("a");
    link.className = "button small";
    link.href = unlockHref;
    link.dataset.action = "close-modal";
    link.setAttribute("aria-label", `${unlockAction} for page ${number}`);
    link.textContent = unlockAction;
    message.append(label, link);
    overlay.append(message);
    return overlay;
  }

  function samplePlaceholder(record) {
    const placeholder = document.createElement("div");
    placeholder.className = "pdf-page-placeholder";
    placeholder.setAttribute("aria-hidden", "true");
    record.sheet.replaceChildren(placeholder);
    if (record.number >= 2) {
      const overlay = lockedMessage(record.number);
      overlay.style.top = record.number === 2 ? "47%" : "0";
      overlay.style.bottom = "5%";
      record.sheet.append(overlay);
    }
  }

  function trimSamplePages(keepNumber) {
    // Large PDFs keep their scroll slots, but not every decoded high-resolution
    // image in memory. Nearby pages are fetched again when needed.
    const loaded = [...samplePages.values()].filter((record) => record.loaded);
    for (const record of loaded) {
      if (loaded.filter((item) => item.loaded).length <= 6) break;
      if (record.number === keepNumber || record.number === pageNumber || visiblePages.has(record.number)) continue;
      record.sheet.querySelector("img").src = "";
      record.loaded = false;
      record.text = "";
      samplePlaceholder(record);
    }
  }

  async function loadSamplePage(number) {
    const record = samplePages.get(number);
    if (!record || disposed || accessLost) return;
    if (record.loaded) return;
    if (record.promise) return record.promise;
    const job = renderQueue.then(async () => {
      if (disposed || accessLost) return;
      const result = await request(`pages/${number}`);
      const image = await imageElement(result);
      if (disposed || accessLost) return;
      record.sheet.style.aspectRatio = `${result.width} / ${result.height}`;
      record.sheet.replaceChildren(image);
      if (result.visibleFraction < 1) {
        const overlay = lockedMessage(number);
        overlay.style.top = `${100 * result.contentHeight * result.visibleFraction / result.height}%`;
        overlay.style.bottom = `${100 * (result.height - result.contentHeight) / result.height}%`;
        record.sheet.append(overlay);
      }
      record.text = result.text || (result.visibleFraction === 0
        ? `${unlockMessage}.`
        : "This sample contains scanned images. Use the page image to read its visible content.");
      record.loaded = true;
      if (number === pageNumber) accessibleText.textContent = record.text;
      trimSamplePages(number);
    });
    // Serialize automatic loading so scrolling cannot flood the PDF renderer.
    renderQueue = job.catch(() => {});
    record.promise = job;
    try {
      await job;
    } finally {
      record.promise = null;
    }
  }

  function autoLoad(number) {
    loadSamplePage(number).catch((error) => {
      if (disposed || accessLost || error.name === "AbortError") return;
      status.textContent = error.message;
      const record = samplePages.get(number);
      const retry = document.createElement("button");
      retry.className = "pdf-page-retry";
      retry.dataset.pdfAction = "retry-page";
      retry.dataset.pageNumber = String(number);
      retry.textContent = `Retry loading page ${number}`;
      if (!record.sheet.querySelector(".pdf-page-retry")) record.sheet.append(retry);
    });
  }

  function sampleScroll() {
    if (!sample || disposed || accessLost) return;
    const top = stage.getBoundingClientRect().top + 24;
    let nearest;
    let distance = Infinity;
    for (const number of visiblePages) {
      const record = samplePages.get(number);
      const delta = Math.abs(record.card.getBoundingClientRect().top - top);
      if (delta < distance) { distance = delta; nearest = record; }
    }
    if (nearest) {
      pageNumber = nearest.number;
      accessibleText.textContent = nearest.text || (nearest.number > 2 ? `${unlockMessage}.` : "");
      if (!busy) {
        controls();
        status.textContent = `Page ${pageNumber} of ${metadata.pageCount}`;
      }
    }
  }

  if (sample) {
    frame.classList.add("pdf-scroll-stack");
    for (let number = 1; number <= metadata.pageCount; number++) {
      const card = document.createElement("article");
      card.className = "pdf-scroll-page";
      card.dataset.pageNumber = String(number);
      card.setAttribute("aria-label", `Page ${number} of ${metadata.pageCount}`);
      const label = document.createElement("p");
      label.className = "pdf-scroll-page-label";
      label.textContent = `Page ${number}`;
      const sheet = document.createElement("div");
      sheet.className = "pdf-scroll-sheet";
      const record = { number, card, sheet, loaded: false, promise: null, text: "" };
      samplePages.set(number, record);
      samplePlaceholder(record);
      card.append(label, sheet);
      frame.append(card);
    }
  }

  async function showPage(number) {
    if (disposed || busy) return;
    if (!Number.isInteger(number) || number < 1 || number > metadata.pageCount) {
      status.textContent = `Enter a page number from 1 to ${metadata.pageCount}.`;
      return;
    }
    busy = true;
    controls();
    status.textContent = `Loading page ${number}…`;
    try {
      if (sample) {
        await loadSamplePage(number);
        if (disposed || accessLost) return;
        pageNumber = number;
        const record = samplePages.get(number);
        accessibleText.textContent = record.text;
        fitPage();
        stage.scrollTo({ top: stage.scrollTop + record.card.getBoundingClientRect().top - stage.getBoundingClientRect().top - 12, left: 0 });
        status.textContent = `Page ${number} of ${metadata.pageCount}`;
        return;
      }
      const result = await request(`pages/${number}`);
      const image = await imageElement(result);
      if (disposed) return;
      pageNumber = number;
      frame.replaceChildren(image);
      accessibleText.textContent =
        result.text || "This page contains scanned images. Use the PDF page image to read its content.";
      printReady = false;
      stack.replaceChildren();
      fitPage();
      stage.scrollTo({ top: 0, left: 0 });
      status.textContent = `Page ${number} of ${metadata.pageCount}`;
    } catch (error) {
      if (!disposed && error.name !== "AbortError") status.textContent = error.message;
    } finally {
      busy = false;
      if (!disposed) {
        controls();
        if (sample && !accessLost) for (const number of visiblePages) autoLoad(number);
      }
    }
  }

  async function preparePrint(openDialog = true) {
    if (disposed || busy) return;
    busy = true;
    printReady = false;
    stack.replaceChildren();
    controls();
    try {
      // Every page request checks live subscription access on the server.
      // Sample print jobs include page 1 and the already-redacted page 2,
      // never the remainder of the document.
      await renderQueue;
      for (let number = 1; number <= printPageCount; number++) {
        status.textContent = `Preparing print: page ${number} of ${printPageCount}…`;
        const result = await request(`pages/${number}`);
        const image = await imageElement(result);
        if (disposed) return;
        const page = document.createElement("article");
        page.className = `pdf-print-page ${result.landscape ? "landscape" : "portrait"}`;
        page.append(image);
        stack.append(page);
      }
      await request("viewer");
      if (disposed) return;
      printReady = true;
      status.textContent = `${printPageCount} ${sample ? "sample " : ""}pages ready to print.`;
      if (openDialog) window.print();
    } catch (error) {
      printReady = false;
      stack.replaceChildren();
      if (!disposed && error.name !== "AbortError") status.textContent = error.message;
    } finally {
      busy = false;
      if (!disposed) {
        controls();
        if (sample && !accessLost) for (const number of visiblePages) autoLoad(number);
      }
    }
  }

  async function action(event) {
    const button = event.target.closest("[data-pdf-action]");
    if (!button || busy) return;
    const name = button.dataset.pdfAction;
    if (name === "previous") await showPage(pageNumber - 1);
    if (name === "next") await showPage(pageNumber + 1);
    if (name === "retry-page") await showPage(Number(button.dataset.pageNumber));
    if (["zoom-in", "zoom-out", "fit"].includes(name)) {
      busy = true;
      controls();
      try {
        await request("viewer");
        if (disposed) return;
        zoom = name === "fit" ? 1 : Math.min(3, Math.max(0.75, zoom + (name === "zoom-in" ? 0.25 : -0.25)));
        fitPage(true);
      } catch (error) {
        if (!disposed) status.textContent = error.message;
      } finally {
        busy = false;
        if (!disposed) controls();
      }
    }
    if (name === "print") await preparePrint();
  }
  async function jump() {
    const number = Number(pageInput.value);
    if (!Number.isInteger(number) || number < 1 || number > metadata.pageCount) {
      pageInput.value = pageNumber;
      status.textContent = `Enter a page number from 1 to ${metadata.pageCount}.`;
      return;
    }
    await showPage(number);
  }
  function beforePrint() {
    root.classList.toggle("pdf-print-not-ready", !printReady);
  }
  function afterPrint() {
    printReady = false;
    stack.replaceChildren();
    if (!disposed) status.textContent = "Print window closed. Select Print to prepare the pages again.";
  }
  function pageKey(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      jump();
    }
  }
  function contextMenu(event) { event.preventDefault(); }
  root.addEventListener("click", action);
  pageInput.addEventListener("change", jump);
  pageInput.addEventListener("keydown", pageKey);
  frame.addEventListener("contextmenu", contextMenu);
  if (sample) stage.addEventListener("scroll", sampleScroll, { passive: true });
  window.addEventListener("beforeprint", beforePrint);
  window.addEventListener("afterprint", afterPrint);
  const resize = new ResizeObserver(() => fitPage(true));
  resize.observe(stage);
  await showPage(1);
  if (sample && !disposed && !accessLost) {
    pageObserver = new IntersectionObserver((entries) => {
      if (disposed || accessLost) return;
      for (const entry of entries) {
        const number = Number(entry.target.dataset.pageNumber);
        if (entry.isIntersecting) {
          visiblePages.add(number);
          if (!busy) autoLoad(number);
        } else visiblePages.delete(number);
      }
      sampleScroll();
    }, { root: stage, rootMargin: "0px", threshold: 0 });
    for (const record of samplePages.values()) pageObserver.observe(record.card);
  }
  return {
    dispose() {
      disposed = true;
      abort.abort();
      resize.disconnect();
      pageObserver?.disconnect();
      root.removeEventListener("click", action);
      pageInput.removeEventListener("change", jump);
      pageInput.removeEventListener("keydown", pageKey);
      frame.removeEventListener("contextmenu", contextMenu);
      stage.removeEventListener("scroll", sampleScroll);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      stack.replaceChildren();
      samplePages.clear();
    },
  };
}
