/**
 * Central project-access presentation.
 *
 * This is a visitor-facing navigation gate, not authentication.
 * Case study files on GitHub Pages stay publicly reachable by direct URL
 * and in the Git repository. Switching defaultMode and republishing
 * changes what ordinary navigation does.
 *
 * defaultMode: "request" or "public" (applies to the public site; local
 * previews on localhost / 127.0.0.1 always open every project)
 * projectOverrides: { "<project id or route slug>": "request" | "public" }
 *
 *   npm run access:request
 *   npm run access:public
 */
(function (window, document) {
  "use strict";

  var ACCESS = {
    defaultMode: "request",
    projectOverrides: {},
  };

  window.PORTFOLIO_ACCESS = ACCESS;

  /*
   * Environment policy. The owner previews the site from a loopback origin, where
   * every project opens directly. Any other origin (the public GitHub Pages site)
   * uses ACCESS above. The hostname is the only input: no URL parameter, hash,
   * storage flag or on-page control can switch it.
   */
  var LOCAL_PREVIEW_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
  var isLocalPreview = LOCAL_PREVIEW_HOSTS.indexOf(window.location.hostname) !== -1;

  var SLUG_TO_ID = {
    "tax-advice": "write",
    pathfinder: "pathfinder",
    "agent-os": "agentos",
    chatpwc: "chatpwc",
    "ai-design-system": "enterprise-ai-design-system",
    "ma-path": "map",
    pulse: "pulse",
    dcb: "dcb",
    // Independent Labs
    "layout-studio": "layout-studio",
    "garmin-health-companion": "garmin-health-companion",
    "ai-design-review": "ai-design-review",
    "trainer-workspace": "trainer-workspace",
  };

  var ID_TO_SLUG = {
    write: "tax-advice",
    pathfinder: "pathfinder",
    agentos: "agent-os",
    chatpwc: "chatpwc",
    "enterprise-ai-design-system": "ai-design-system",
    map: "ma-path",
    pulse: "pulse",
    dcb: "dcb",
    "layout-studio": "layout-studio",
    "garmin-health-companion": "garmin-health-companion",
    "ai-design-review": "ai-design-review",
    "trainer-workspace": "trainer-workspace",
  };

  var dialog = null;
  var backdrop = null;
  var lastFocus = null;
  var scrollY = 0;
  var keyHandler = null;
  var previewState = { token: 0, url: "" };

  function beginPreviewLoad(state, url) {
    state.token += 1;
    state.url = String(url || "");
    return state.token;
  }

  function previewLoadResult(state, token, outcome) {
    if (token !== state.token) return { action: "ignore" };
    if (outcome !== "load" || !state.url) return { action: "fallback" };
    return { action: "show", url: state.url };
  }

  function normalizeMode(value) {
    return value === "public" ? "public" : "request";
  }

  function resolveId(key) {
    var value = String(key || "");
    if (ID_TO_SLUG[value]) return value;
    if (SLUG_TO_ID[value]) return SLUG_TO_ID[value];
    return value;
  }

  function modeFor(key) {
    var id = resolveId(key);
    var slug = ID_TO_SLUG[id] || String(key || "");
    var overrides = ACCESS.projectOverrides || {};
    if (Object.prototype.hasOwnProperty.call(overrides, id)) return normalizeMode(overrides[id]);
    if (Object.prototype.hasOwnProperty.call(overrides, slug)) return normalizeMode(overrides[slug]);
    return normalizeMode(ACCESS.defaultMode);
  }

  function isGated(key) {
    if (!key || isLocalPreview) return false;
    var id = resolveId(key);
    if (!ID_TO_SLUG[id] && !SLUG_TO_ID[String(key)]) return false;
    return modeFor(key) !== "public";
  }

  function displayName(key) {
    var id = resolveId(key);
    var knowledge = window.PortfolioKnowledge;
    if (knowledge && typeof knowledge.getProjectById === "function") {
      var project = knowledge.getProjectById(id);
      if (project && project.name) return project.name;
    }
    if (knowledge && typeof knowledge.getAllProjects === "function") {
      var match = knowledge.getAllProjects().filter(function (project) {
        return project.id === id;
      })[0];
      if (match && match.name) return match.name;
    }
    return id;
  }

  function projectFor(key) {
    var knowledge = window.PortfolioKnowledge;
    if (!knowledge || typeof knowledge.getProjectById !== "function") return null;
    return knowledge.getProjectById(resolveId(key));
  }

  /*
   * Only the reviewed, public-safe `preview` fields of a registry entry reach the dialog
   * (image, alt text, category, summary, caption). A project without an approved image, or an
   * image that fails to load, gets the text-only layout.
   * Independent Labs show image, name, summary and one availability line only: their category,
   * caption and stage stay in the registry and are not repeated in the dialog.
   */
  function previewFor(key) {
    var project = projectFor(key);
    var preview = (project && project.preview) || {};
    var isLab = !!(project && project.group === "labs");
    return {
      name: (project && project.name) || displayName(key),
      lab: isLab,
      category: isLab ? "" : preview.category || "",
      summary: preview.summary || "",
      image: preview.image || "",
      alt: preview.alt || "",
      caption: isLab ? "" : preview.caption || "",
      note: isLab ? "Project details available on request." : "Full case study available on request.",
      cta: isLab ? "Request project details" : "Request full case study",
      group: project && !isLab ? "Professional work" : "",
    };
  }

  function contactEmail() {
    var knowledge = window.PortfolioKnowledge;
    if (knowledge && knowledge.profile && knowledge.profile.email) return knowledge.profile.email;
    return "michaelgeng0423@gmail.com";
  }

  function contactHref(name) {
    return (
      "mailto:" +
      contactEmail() +
      "?subject=" +
      encodeURIComponent("Portfolio — Request access to " + name)
    );
  }

  function portfolioRoot() {
    var scripts = document.getElementsByTagName("script");
    var i;
    for (i = 0; i < scripts.length; i++) {
      var abs = scripts[i].src || "";
      var match = abs.match(/^(.*\/)assets\/js\/project-access\.js(?:\?.*)?$/);
      if (match) return match[1];
    }
    return "";
  }

  function slugFromHash(hash) {
    var match = String(hash || "").match(/(?:^|#)\/project\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }

  function focusable() {
    if (!dialog) return [];
    return Array.prototype.slice.call(
      dialog.querySelectorAll("a[href], button:not([disabled])")
    );
  }

  function onKey(event) {
    if (!dialog || dialog.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    var items = focusable();
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function ensure() {
    if (dialog) return;
    backdrop = document.createElement("div");
    backdrop.className = "pa-backdrop";
    backdrop.hidden = true;
    backdrop.addEventListener("click", close);

    dialog = document.createElement("div");
    dialog.className = "pa-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "pa-title");
    dialog.setAttribute("aria-describedby", "pa-body pa-note");
    dialog.hidden = true;
    dialog.innerHTML =
      '<button type="button" class="pa-close" data-pa-close aria-label="Close">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" ' +
      'stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
      "</button>" +
      '<figure class="pa-media" hidden>' +
      '<img class="pa-media__img" alt="" decoding="async" />' +
      '<p class="pa-media__status" role="status" hidden></p>' +
      '<figcaption class="pa-media__caption" hidden></figcaption>' +
      "</figure>" +
      '<div class="pa-content">' +
      '<p class="pa-eyebrow" id="pa-category"></p>' +
      '<h2 id="pa-title"></h2>' +
      '<p id="pa-body"></p>' +
      '<p class="pa-note" id="pa-note"></p>' +
      '<div class="pa-actions">' +
      '<a class="pa-primary" id="pa-contact"></a>' +
      '<button type="button" class="pa-secondary" data-pa-close>Not now</button>' +
      "</div>" +
      "</div>";

    dialog.addEventListener("click", function (event) {
      if (event.target.closest("[data-pa-close]")) close();
    });

    document.body.appendChild(backdrop);
    document.body.appendChild(dialog);
  }

  function lockScroll() {
    scrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.top = "-" + scrollY + "px";
    document.body.classList.add("pa-lock");
  }

  function unlockScroll() {
    document.body.classList.remove("pa-lock");
    document.body.style.top = "";
    window.scrollTo(0, scrollY);
  }

  function showTextOnly() {
    if (!dialog) return;
    dialog.querySelector(".pa-media").hidden = true;
    dialog.classList.add("pa-dialog--text");
  }

  function focusWithoutScroll(node) {
    if (!node || typeof node.focus !== "function") return;
    if (dialog && dialog.contains(node)) return;
    try {
      node.focus({ preventScroll: true });
    } catch (err) {
      node.focus();
    }
  }

  function invokingControl(trigger) {
    if (trigger && typeof trigger.focus === "function" && (!dialog || !dialog.contains(trigger))) return trigger;
    var active = document.activeElement;
    if (active && typeof active.focus === "function" && (!dialog || !dialog.contains(active))) return active;
    return null;
  }

  function clearShownImage(img) {
    if (!img) return;
    img.removeAttribute("src");
    img.alt = "";
    img.classList.add("is-pending");
  }

  function setPreviewStatus(media, text) {
    if (!media) return;
    var status = media.querySelector(".pa-media__status");
    if (!status) return;
    if (!text) {
      status.hidden = true;
      status.textContent = "";
      return;
    }
    status.hidden = false;
    status.textContent = text;
  }

  function loadPreview(img, url, alt) {
    var token = beginPreviewLoad(previewState, url);
    var media = img.closest ? img.closest(".pa-media") : null;
    clearShownImage(img);
    setPreviewStatus(media, "Loading preview");
    function finish(outcome) {
      var result = previewLoadResult(previewState, token, outcome);
      if (result.action === "ignore") return;
      img.classList.remove("is-pending");
      if (result.action !== "show") {
        img.removeAttribute("src");
        img.alt = "";
        setPreviewStatus(media, "");
        showTextOnly();
        return;
      }
      setPreviewStatus(media, "");
      img.alt = alt || "";
      img.src = result.url;
    }
    var loader = new Image();
    loader.onload = function () { finish("load"); };
    loader.onerror = function () { finish("error"); };
    loader.src = url;
    if (loader.complete) finish(loader.naturalWidth ? "load" : "error");
  }

  function fillDialog(options) {
    var key = options.slug || options.id;
    var p = previewFor(key);
    var name = options.name || p.name;
    var media = dialog.querySelector(".pa-media");
    var img = media.querySelector(".pa-media__img");
    var caption = media.querySelector(".pa-media__caption");
    var category = [p.group, p.category].filter(Boolean).join(" \u00b7 ");
    var eyebrow = dialog.querySelector("#pa-category");

    eyebrow.textContent = p.lab ? "" : category || "Project access";
    eyebrow.hidden = p.lab;
    dialog.querySelector("#pa-title").textContent = name;
    dialog.querySelector("#pa-body").textContent =
      p.summary ||
      "I share detailed case studies and interactive prototypes upon request. If you'd like to explore " +
        name +
        " in more detail, please get in touch.";
    dialog.querySelector("#pa-note").textContent = p.note;
    var contact = dialog.querySelector("#pa-contact");
    contact.textContent = p.cta;
    contact.href = contactHref(name);

    dialog.classList.remove("pa-dialog--text");
    if (p.image) {
      caption.textContent = p.caption;
      caption.hidden = !p.caption;
      media.hidden = false;
      loadPreview(img, portfolioRoot() + p.image, p.alt);
    } else {
      beginPreviewLoad(previewState, "");
      clearShownImage(img);
      setPreviewStatus(media, "");
      showTextOnly();
    }
  }

  function open(options) {
    options = options || {};
    ensure();
    fillDialog(options);
    lastFocus = invokingControl(options.trigger);
    backdrop.hidden = false;
    dialog.hidden = false;
    lockScroll();
    var shell = document.getElementById("la-shell");
    if (shell) shell.setAttribute("inert", "");
    if (!keyHandler) {
      keyHandler = onKey;
      document.addEventListener("keydown", keyHandler);
    }
    var closeBtn = dialog.querySelector(".pa-close");
    window.requestAnimationFrame(function () {
      if (closeBtn) closeBtn.focus();
    });
  }

  function close() {
    if (!dialog || dialog.hidden) return;
    dialog.hidden = true;
    backdrop.hidden = true;
    var shell = document.getElementById("la-shell");
    if (shell) shell.removeAttribute("inert");
    if (keyHandler) {
      document.removeEventListener("keydown", keyHandler);
      keyHandler = null;
    }
    unlockScroll();
    beginPreviewLoad(previewState, "");
    clearShownImage(dialog.querySelector(".pa-media__img"));
    setPreviewStatus(dialog.querySelector(".pa-media"), "");
    var returnTo = lastFocus;
    lastFocus = null;
    var active = document.activeElement;
    if (active && dialog.contains(active) && typeof active.blur === "function") active.blur();
    var schedule = window.requestAnimationFrame || function (fn) { fn(); };
    schedule(function () { focusWithoutScroll(returnTo); });
  }

  window.PortfolioAccess = {
    isLocalPreview: isLocalPreview,
    isGated: isGated,
    modeFor: modeFor,
    displayName: displayName,
    slugFromHash: slugFromHash,
    portfolioRoot: portfolioRoot,
    open: open,
    close: close,
    beginPreviewLoad: beginPreviewLoad,
    previewLoadResult: previewLoadResult,
  };
})(window, document);
