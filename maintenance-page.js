(() => {
  const body = document.body;
  const preview = body.dataset.preview === "true";
  let offset = Date.parse(body.dataset.serverNow) - Date.now();
  let endsAt = body.dataset.endsAt;
  let action = body.dataset.endAction;
  let checking = false;
  if (!preview && /^#\/admin(?:[/?]|$)/.test(location.hash)) {
    location.replace("/admin#/admin");
    return;
  }
  function update() {
    if (!endsAt) return;
    const remaining = Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now() - offset) / 1000));
    const days = Math.floor(remaining / 86400);
    const hours = Math.floor(remaining % 86400 / 3600);
    const minutes = Math.floor(remaining % 3600 / 60);
    const seconds = remaining % 60;
    document.querySelector("#maintenance-countdown").textContent =
      `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
    if (!remaining) {
      document.querySelector("#timer-label").textContent = action === "automatic"
        ? "Checking whether the library is ready…" : "We're finishing up. Please check back soon.";
    }
  }
  async function check() {
    if (preview || checking) return;
    checking = true;
    try {
      const response = await fetch("/api/maintenance", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (!data.maintenance.enabled || data.bypass) {
        location.reload();
        return;
      }
      const current = data.maintenance;
      if (current.endsAt !== endsAt || current.endAction !== action ||
          JSON.stringify(current.content) !== body.dataset.content) {
        // Changes to saved page text or the timer should reach open visitor tabs too.
        location.reload();
        return;
      }
      offset = Date.parse(current.serverNow) - Date.now();
      update();
    } catch {
      // Keep showing maintenance if the network is temporarily unavailable.
    } finally { checking = false; }
  }
  document.querySelector("#retry-button").addEventListener("click", () => location.reload());
  window.addEventListener("hashchange", () => {
    if (!preview && /^#\/admin(?:[/?]|$)/.test(location.hash)) location.replace("/admin#/admin");
  });
  update();
  setInterval(update, 1000);
  if (!preview) { void check(); setInterval(check, 10000); }
})();
