(function exposeGoogleSignIn() {
  let library;
  let version = 0;

  function loadLibrary() {
    if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
    if (library) return library;
    library = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client?hl=en";
      script.async = true;
      const timeout = setTimeout(() => {
        script.remove();
        library = null;
        reject(new Error("Google could not load. Check your internet connection or use email and password."));
      }, 15000);
      script.onload = () => {
        clearTimeout(timeout);
        if (window.google?.accounts?.id) resolve(window.google.accounts.id);
        else { library = null; reject(new Error("Google sign-in is unavailable. Use email and password or try again.")); }
      };
      script.onerror = () => {
        clearTimeout(timeout);
        script.remove();
        library = null;
        reject(new Error("Google could not load. Check your internet connection or use email and password."));
      };
      document.head.append(script);
    });
    return library;
  }

  async function mount(root, options) {
    const generation = ++version;
    const button = root.querySelector(".google-button");
    const message = root.querySelector(".google-feedback");
    const retry = root.querySelector(".google-retry");
    const current = () => generation === version && root.isConnected;
    const feedback = (text, error = false) => {
      if (!current()) return;
      message.textContent = text;
      message.classList.toggle("google-error", error);
      message.setAttribute("role", error ? "alert" : "status");
    };
    const link = root.dataset.googleIntent === "link";
    button.replaceChildren();
    button.inert = false;
    retry.hidden = true;
    feedback("Loading Google sign-in…");
    retry.onclick = () => { void mount(root, options); };
    try {
      const google = await loadLibrary();
      if (!current()) return;
      const challenge = options.challenge || await options.api("/api/auth/google/challenge", {
        method: "POST", body: JSON.stringify({ intent: "signin" }),
      });
      if (!current()) return;
      google.initialize({
        client_id: challenge.clientId,
        nonce: challenge.nonce,
        ux_mode: "popup",
        auto_select: false,
        callback: async (response) => {
          if (!current() || button.inert) return;
          button.inert = true;
          feedback(link ? "Linking Google…" : "Signing in…");
          try {
            const result = await options.api("/api/auth/google/credential", {
              method: "POST", body: JSON.stringify({ credential: response.credential }),
            });
            if (current()) options.onSuccess(result);
          } catch (error) {
            if (!current()) return;
            button.replaceChildren();
            feedback(`${error.message}${link ? " Verify your website password again to restart linking." : ""}`, true);
            retry.hidden = link;
          }
        },
      });
      google.renderButton(button, {
        theme: "outline", size: "large", type: "standard", text: "continue_with",
        locale: "en",
        shape: "rectangular", logo_alignment: "left",
        width: Math.min(400, Math.floor(root.getBoundingClientRect().width)),
      });
      feedback(link ? "Choose Google to finish linking. Use the same email as your website account." : "");
    } catch (error) {
      feedback(`${error.message}${link ? " Verify your website password again to restart linking." : ""}`, true);
      retry.hidden = link;
    }
  }

  window.GoogleSignIn = Object.freeze({ mount, reset: () => { version++; } });
})();
