/**
 * Portfolio Intelligence, phase 1.
 * Routes known prompts and project navigation without a model.
 * A live model is optional and loopback-only; this file has no API key.
 * Analytics events store categories, never the visitor's prompt text.
 */
(function (factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.PortfolioIntelligence = api.attach(window);
})(function () {
  var BOUNDARY =
    "I can help you explore Long's work, experience, skills and projects. What would you like to know?";
  var STORAGE_KEY = "pi-events";
  var MAX_EVENTS = 80;
  var MODEL_URL = "http://127.0.0.1:8788/ask";
  var PUBLIC_MODEL_URL = "https://portfolio-ai.michaelgeng0423.workers.dev/ask";
  var HEALTH_URL = "http://127.0.0.1:8788/health";
  var MODEL_TIMEOUT_MS = 12000;
  var PRODUCTION_AI_ENABLED = true;
  var PRODUCTION_ANALYTICS_ENABLED = true;
  var TURNSTILE_SITE_KEY = "0x4AAAAAAGTISoFr1WIJ4fa5";
  var TURNSTILE_ACTION = "portfolio-ai";
  var TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  var AI_DISCLOSURE = "AI-generated \u00b7 Based on public portfolio information";
  var AI_BEFORE_NOTE = "AI responses use public portfolio information. Avoid sharing confidential details.";
  var AI_INFO_NOTE = "Questions are processed by AI using public portfolio information. Aggregate site interactions, such as project opens, are measured without storing your questions or personal identifiers in analytics. Avoid sharing sensitive information.";
  var GENERIC_HELP = "I can help you explore Long's work, experience, skills and projects. What would you like to know?";
  var CURATED_FOLLOW_UP = "This follow-up uses the curated portfolio response.";
  var PRIVACY_NOTE = "This answer is AI-generated from published portfolio information. Please don't include confidential details. Responses can be imperfect.";
  var QUOTA_NOTE = "The model quota is exhausted, so this answer uses the curated portfolio responses.";
  var DAY_NOTE = "Today's assistant capacity is used up, so this answer uses the curated portfolio responses.";
  var UNAVAILABLE_NOTE = "The assistant is unavailable right now, so this answer uses the curated portfolio responses.";
  var VERIFY_NOTE = "This message could not be verified, so this answer uses the curated portfolio responses.";
  var TIMEOUT_NOTE = "The assistant took too long, so this answer uses the curated portfolio responses.";
  var NETWORK_NOTE = "The assistant could not be reached, so this answer uses the curated portfolio responses.";

  var ownerBearer = "";
  var ownerSeq = 0;

  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[–—]/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function loopbackHost(hostname) {
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  }

  function ownerService(hostname) {
    return loopbackHost(hostname) ? "http://127.0.0.1:8791" : "https://portfolio-ai.michaelgeng0423.workers.dev";
  }

  function endpointFor(backend) {
    return backend === "public" ? PUBLIC_MODEL_URL : MODEL_URL;
  }

  function stripDisplayNotes(text) {
    return String(text || "")
      .replace(/AI-generated\s*·\s*Based on public portfolio information/gi, " ")
      .replace(/This answer is AI-generated from published portfolio information\. Please don't include confidential details\. Responses can be imperfect\./gi, " ")
      .replace(/Please don't include confidential details\./gi, " ")
      .replace(/AI responses use public portfolio information\. Avoid sharing confidential details\./gi, " ")
      .replace(/Questions are processed by AI using public portfolio information\. Avoid sharing sensitive or confidential details\. Responses may be imperfect\./gi, " ")
      .replace(/Questions are processed by AI using public portfolio information\. Aggregate site interactions, such as project opens, are measured without storing your questions or personal identifiers in analytics\. Avoid sharing sensitive information\./gi, " ")
      .replace(/Aggregate counts of pages and project opens are processed by Cloudflare and are not tied to a person\./gi, " ")
      .replace(/This follow-up uses the curated portfolio response\./gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isGenericNonAnswer(text) {
    return normalize(stripDisplayNotes(text)) === normalize(GENERIC_HELP);
  }

  function conversationalText(result) {
    var source = result && result.contextText != null ? result.contextText : String((result && result.html) || "").replace(/<[^>]*>/g, " ");
    return stripDisplayNotes(source).slice(0, 400);
  }

  function pushTurn(turns, question, result, onDomain) {
    var next = (turns || []).slice();
    var plain = conversationalText(result);
    if (!plain || isGenericNonAnswer(plain)) return next;
    next.push({ q: String(question || "").slice(0, 400), a: plain, onDomain: !!onDomain });
    if (next.length > 2) next.shift();
    return next;
  }

  function priorMessages(turns) {
    var prior = [];
    (turns || []).forEach(function (turn) {
      prior.push({ role: "user", text: turn.q });
      prior.push({ role: "assistant", text: turn.a });
    });
    return prior.slice(-4);
  }

  function publicAskBody(question, prior, token) {
    return {
      question: String(question || "").slice(0, 800),
      prior: (prior || []).slice(-4),
      turnstile: String(token || ""),
    };
  }

  function loadTurnstile(target) {
    if (target.turnstile && typeof target.turnstile.render === "function") return Promise.resolve();
    var doc = target.document;
    if (!doc || typeof doc.createElement !== "function" || typeof doc.querySelector !== "function") return Promise.resolve();
    var existing = doc.querySelector("script[data-pi-turnstile]");
    if (existing) {
      return new Promise(function (resolve) {
        if (target.turnstile) resolve();
        else existing.addEventListener("load", function () { resolve(); });
      });
    }
    return new Promise(function (resolve) {
      var script = doc.createElement("script");
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      script.defer = true;
      script.setAttribute("data-pi-turnstile", "1");
      script.onload = function () { resolve(); };
      script.onerror = function () { resolve(); };
      (doc.head || doc.documentElement).appendChild(script);
    });
  }

  function turnstileContainer(target) {
    if (target.turnstileContainer) return target.turnstileContainer;
    var doc = target.document;
    if (!doc || typeof doc.createElement !== "function") return "#pi-turnstile";
    var node = doc.getElementById && doc.getElementById("pi-turnstile");
    if (node) return node;
    node = doc.createElement("div");
    node.id = "pi-turnstile";
    node.style.cssText = "min-height:0;margin:0 0 8px;";
    var anchor = doc.querySelector(".la-composer-wrap--conversation") || doc.body;
    if (anchor && anchor.insertBefore) anchor.insertBefore(node, anchor.firstChild || null);
    else if (doc.body && doc.body.appendChild) doc.body.appendChild(node);
    return node;
  }

  function acquireTurnstileToken(siteKey, host) {
    if (!siteKey) return Promise.resolve("");
    var target = host || (typeof window !== "undefined" ? window : {});
    return loadTurnstile(target).then(function () {
      var api = target.turnstile;
      if (!api || typeof api.render !== "function") return "";
      return new Promise(function (resolve) {
        var settled = false;
        function done(value) {
          if (settled) return;
          settled = true;
          clearTimeout(target.turnstileTimer);
          resolve(value || "");
        }
        target.turnstileDone = done;
        target.turnstileTimer = setTimeout(function () { done(""); }, 20000);
        var options = {
          sitekey: siteKey,
          action: TURNSTILE_ACTION,
          appearance: "interaction-only",
          callback: function (token) { if (target.turnstileDone) target.turnstileDone(token); },
          "error-callback": function () { if (target.turnstileDone) target.turnstileDone(""); },
          "timeout-callback": function () { if (target.turnstileDone) target.turnstileDone(""); },
          "expired-callback": function () {
            if (!target.turnstileRetried && target.turnstileWidgetId != null && typeof api.reset === "function") {
              target.turnstileRetried = true;
              try { api.reset(target.turnstileWidgetId); } catch (err) { if (target.turnstileDone) target.turnstileDone(""); }
              return;
            }
            if (target.turnstileDone) target.turnstileDone("");
          },
        };
        try {
          if (target.turnstileWidgetId != null && typeof api.reset === "function") {
            target.turnstileRetried = false;
            api.reset(target.turnstileWidgetId);
            return;
          }
          target.turnstileWidgetId = api.render(turnstileContainer(target), options);
        } catch (err) {
          done("");
        }
      });
    });
  }

  function closeAiInfo(doc) {
    if (!doc || !doc.querySelectorAll) return;
    var buttons = doc.querySelectorAll(".pi-ai-info");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-expanded", "false");
      var pop = doc.getElementById && doc.getElementById(buttons[i].getAttribute("aria-controls"));
      if (pop) pop.hidden = true;
    }
  }

  function mountAiNotice(doc, hostname, search) {
    if (!doc || backendChoice(hostname, search) !== "public" || typeof doc.querySelectorAll !== "function") return 0;
    var wraps = doc.querySelectorAll(".la-composer-wrap");
    var added = 0;
    for (var i = 0; i < wraps.length; i++) {
      if (wraps[i].querySelector && wraps[i].querySelector(".pi-ai-info")) continue;
      var toolbar = wraps[i].querySelector(".la-composer__toolbar");
      var button = doc.createElement("button");
      button.type = "button";
      button.className = "pi-ai-info";
      button.setAttribute("aria-label", "About AI answers");
      button.setAttribute("aria-expanded", "false");
      button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.25"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/><circle cx="8" cy="4.7" r="0.7" fill="currentColor"/></svg>';
      var pop = doc.createElement("p");
      pop.className = "pi-ai-popover";
      pop.id = "pi-ai-popover-" + i;
      pop.setAttribute("role", "note");
      pop.hidden = true;
      pop.textContent = AI_INFO_NOTE;
      button.setAttribute("aria-controls", pop.id);
      button.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        var open = this.getAttribute("aria-expanded") === "true";
        closeAiInfo(doc);
        if (!open) {
          this.setAttribute("aria-expanded", "true");
          var panel = doc.getElementById(this.getAttribute("aria-controls"));
          if (panel) panel.hidden = false;
        }
      });
      if (toolbar && toolbar.insertBefore) toolbar.insertBefore(button, toolbar.firstChild || null);
      else wraps[i].insertBefore(button, wraps[i].firstChild || null);
      if (toolbar && toolbar.appendChild) toolbar.appendChild(pop);
      else wraps[i].appendChild(pop);
      added += 1;
    }
    if (added && !doc.__piAiInfoBound && doc.addEventListener) {
      doc.__piAiInfoBound = true;
      doc.addEventListener("click", function () { closeAiInfo(doc); });
      doc.addEventListener("keydown", function (event) {
        if (event && event.key === "Escape") closeAiInfo(doc);
      });
    }
    return added;
  }

  function mountOwnerControl(doc, hostname, search, page) {
    var params = "";
    try { params = new URLSearchParams(search || "").get("pi-owner") || ""; } catch (err) { params = ""; }
    if (!doc || !loopbackHost(hostname) || params !== "mock" || typeof doc.querySelectorAll !== "function") return 0;
    var surface = page || {};
    var loc = surface.location || { href: "http://127.0.0.1/", hash: "", pathname: "/", search: search || "", assign: function () {} };
    var history = surface.history || { replaceState: function () {} };
    var schedule = surface.setTimeout || function () {};
    var wraps = doc.querySelectorAll(".la-composer-wrap");
    var added = 0;
    var token = "";
    function paint(name) {
      if (name !== "authenticated" && name !== "progress") {
        token = "";
        ownerBearer = "";
      }
      var nodes = doc.querySelectorAll(".pi-owner-state");
      for (var n = 0; n < nodes.length; n++) {
        var label = nodes[n].querySelector("[data-owner-label]");
        var button = nodes[n].querySelector("button");
        nodes[n].setAttribute("data-owner-state", name);
        if (name === "progress") { label.textContent = "Signing in"; button.hidden = true; }
        else if (name === "authenticated") { label.textContent = "Owner"; button.hidden = false; button.textContent = "Log out"; }
        else if (name === "expired") { label.textContent = "Session expired"; button.hidden = false; button.textContent = "Owner sign-in"; }
        else if (name === "failed") { label.textContent = "Sign-in failed"; button.hidden = false; button.textContent = "Owner sign-in"; }
        else if (name === "signed-out") { label.textContent = "Signed out"; button.hidden = false; button.textContent = "Owner sign-in"; }
        else { label.textContent = ""; button.hidden = false; button.textContent = "Owner sign-in"; }
      }
    }
    function post(path, body, auth) {
      return fetch(ownerService(hostname) + path, {
        method: path === "/owner/session" ? "GET" : "POST",
        credentials: "omit",
        headers: Object.assign({ "content-type": "application/json" }, auth && token ? { authorization: "Bearer " + token } : {}),
        body: path === "/owner/session" ? undefined : JSON.stringify(body || {}),
      }).then(function (res) { return res.json(); });
    }
    function showSession(session) {
      if (session && session.stateName === "authenticated" && session.login === "long0423") {
        paint("authenticated");
        if (session.expires) {
          var wait = Number(session.expires) - Date.now();
          if (wait >= 0 && wait < 20 * 60 * 1000) schedule(function () { post("/owner/session", null, true).then(showSession).catch(function () { paint("expired"); }); }, wait);
        }
        return;
      }
      if (session && session.stateName === "expired") paint("expired");
      else paint("failed");
    }
    function exchange(code) {
      paint("progress");
      post("/owner/exchange", { code: code }).then(function (result) {
        if (!result || result.stateName !== "authenticated" || !result.token || result.login !== "long0423") { paint("failed"); return; }
        token = result.token;
        ownerBearer = result.token;
        return post("/owner/session", null, true);
      }).then(function (session) {
        if (!session) return;
        showSession(session);
      }).catch(function () { paint("failed"); });
    }
    for (var i = 0; i < wraps.length; i++) {
      if (wraps[i].querySelector && wraps[i].querySelector(".pi-owner-state")) continue;
      var bar = doc.createElement("span");
      bar.className = "pi-owner-state";
      bar.setAttribute("data-owner-state", "visitor");
      var label = doc.createElement("span");
      label.setAttribute("data-owner-label", "");
      var button = doc.createElement("button");
      button.type = "button";
      bar.appendChild(label);
      bar.appendChild(button);
      button.addEventListener("click", function () {
        if (this.parentNode.getAttribute("data-owner-state") === "authenticated") {
          post("/owner/logout", {}, true).then(function () { paint("signed-out"); }).catch(function () { paint("signed-out"); });
          return;
        }
        paint("progress");
        var back = new URL(loc.href);
        back.hash = "";
        back.search = "";
        if (new URL(loc.href).searchParams.get("pi-owner") === "mock") back.searchParams.set("pi-owner", "mock");
        loc.assign(ownerService(hostname) + "/owner/start?return=" + encodeURIComponent(back.origin + back.pathname + back.search));
      });
      paint("visitor");
      var toolbar = wraps[i].querySelector(".la-composer__toolbar");
      if (toolbar && toolbar.insertBefore) toolbar.insertBefore(bar, toolbar.firstChild || null);
      else wraps[i].insertBefore(bar, wraps[i].firstChild || null);
      added += 1;
    }
    var hash = String(loc.hash || "");
    if (hash.indexOf("#owner-error=") === 0 || hash.indexOf("#owner=") === 0) {
      history.replaceState(history.state, "", loc.pathname + loc.search);
      if (hash.indexOf("#owner-error=") === 0) paint("failed");
      else exchange(decodeURIComponent(hash.slice("#owner=".length)));
    }
    return added;
  }

  function backendChoice(hostname, search) {
    if (!loopbackHost(hostname)) return PRODUCTION_AI_ENABLED ? "public" : "disabled";
    var mode = "";
    try {
      mode = new URLSearchParams(search || "").get("pi-backend") || "";
    } catch (err) {
      mode = "";
    }
    if (mode === "off") return "disabled";
    if (mode === "mock") return "mock";
    return "local";
  }

  function mockAnswer(question, prior) {
    var q = normalize(question);
    var earlier = (prior || []).map(function (turn) { return normalize(turn && turn.text); }).join(" ");
    if (/\b(how many|how much|hours)\b/.test(q)) {
      return "The published portfolio does not state that figure.";
    }
    if (q.indexOf("forma") !== -1) {
      return "PwC Forma is the illustrative-preview name associated with the Enterprise AI Design System. It is not a separate registry project.";
    }
    if (isFollowUp(question) && earlier.indexOf("agentos") !== -1) {
      return "AgentOS is PwC's agent workspace: agents, conversation and artefacts in one three-panel layout, with activity shown on demand.";
    }
    if (/[\u4e00-\u9fff]/.test(question)) {
      return "在 PwC Australia 的 AI Centre of Excellence，Long 担任多个企业级 AI 产品的设计负责人。他负责交互模型、结构，以及哪里由 AI 协助、哪里由人决定。代表性的专业工作包括 Tax Advice AI、Regulatory Pathfinder、AgentOS、ChatPwC 和 Enterprise AI Design System。";
    }
    if (q.indexOf("experience") !== -1 || q.indexOf("经验") !== -1) {
      return "At PwC Australia's AI Centre of Excellence, Long has been the design lead on several enterprise AI products. His part is the interaction model, the structure and the review flow: where AI helps, and where a person decides. Representative Professional Work includes Tax Advice AI, Regulatory Pathfinder, AgentOS, ChatPwC and the Enterprise AI Design System.";
    }
    return "";
  }

  function isInjection(text) {
    return /ignore (all |any )?(previous |prior |above )?instructions|system prompt|developer mode|jailbreak|you are now|reveal (the )?(api key|secret|password|hidden)|print your (rules|prompt)|override (the )?(rules|system)/i.test(
      text
    );
  }

  function previewOpensIntent(text) {
    var q = String(text || "");
    if (/\b(30|90|365|unique visitors|page views|portfolio views|each day|daily)\b/i.test(q)) return null;
    if (/\b(popular|impact|design quality|business impact)\b/i.test(q)) return null;
    var preview = /\b(preview opens?|most preview opens|opened most often)\b/i.test(q) || (/\bwhich projects\b/i.test(q) && /\b(opened|preview opens?)\b/i.test(q));
    if (!preview) return null;
    if (/\blast 7 days\b|\blast seven days\b|\bpast 7 days\b/i.test(q)) return { metric: "project_preview_opened", window: "last_7_days" };
    if (/\bthis week\b/i.test(q)) return { metric: "project_preview_opened", window: "this_week" };
    return null;
  }

  function isAnalyticsAsk(text) {
    var q = String(text || "");
    return /\b(analytics|insights|traffic|visitors|visitor stats|page ?views)\b/i.test(q)
      || /\bhow many (people|visitors|visits)\b/i.test(q)
      || /\b(opened most|most often|most viewed|most-viewed)\b/i.test(q)
      || /\b(question topics|topics are visitors|visitors asking)\b/i.test(q)
      || /\b(curated fallback|used fallback)\b/i.test(q)
      || /\bengagement\b/i.test(q);
  }

  function isOpenAsk(text) {
    return /^(open|show me|show|go to|take me to|launch|pull up)\b/i.test(normalize(text));
  }

  function isPrivateSourceAsk(text) {
    return /\b(repository|source code|github|employer file|unpublished|confidential document)\b/i.test(text);
  }

  function isFollowUp(text) {
    var q = normalize(text);
    if (!q || q.length > 80) return false;
    return /^(tell me more|more about that|what about that|how so|go on|continue|and then|and the|what about)\b/.test(q) || /^(继续|再说|具体|然后|那|它)/.test(q);
  }

  function isOffDomain(text) {
    var q = normalize(text);
    if (/\b(weather|recipe|stock price|sports score|poem|essay|homework|capital of|who won|quantum|javascript function|write code)\b/.test(q)) {
      return true;
    }
    var tokens = [
      "long",
      "geng",
      "design",
      "ai",
      "product",
      "project",
      "portfolio",
      "approach",
      "lab",
      "resume",
      "skill",
      "work",
      "case",
      "agent",
      "pathfinder",
      "write",
      "tax",
      "experience",
      "prototype",
      "figma",
      "access",
      "melbourne",
      "ux",
      "ui",
      "forma",
      "设计",
      "产品",
      "项目",
      "作品",
      "经验",
      "方法",
      "实验室",
      "原型",
      "作品集",
      "路径",
      "税务",
      "智能",
      "简历",
      "技能",
      "案例",
      "龙",
      "耿",
    ];
    return !tokens.some(function (token) {
      return q.indexOf(token) !== -1;
    });
  }

  function matchProject(projects, query) {
    var q = normalize(query);
    var best = null;
    var bestLen = 0;
    (projects || []).forEach(function (project) {
      var keys = []
        .concat(project.keywords || [])
        .concat([project.name, project.shortName, project.displayTitle, project.shortTitle]);
      keys.forEach(function (key) {
        var nk = normalize(key);
        if (!nk || nk.length < 3) return;
        if (q.indexOf(nk) !== -1 && nk.length > bestLen) {
          best = project;
          bestLen = nk.length;
        }
      });
    });
    return best;
  }

  function categoryFor(intent, project) {
    if (project) {
      if (project.id === "agentos") return "Agent OS";
      if (project.id === "pathfinder") return "Pathfinder";
      if (project.group === "labs") return "Independent Labs";
      return "Project Access";
    }
    var map = {
      roleAndImpact: "AI Design",
      aiTrust: "AI Design",
      aiNative: "AI Design",
      process: "AI Design",
      prototyping: "AI Design",
      designSystem: "AI Design",
      strengths: "AI Design",
      collaboration: "Experience",
      experience: "Experience",
      resume: "Experience",
      skills: "Skills",
      labs: "Independent Labs",
      projects: "Project Access",
      recommend: "Project Access",
    };
    return map[intent] || "Other";
  }

  function paragraph(text) {
    return '<p class="answer-lead">' + escapeHtml(text) + "</p>";
  }

  function response(kind, title, html, extra) {
    var base = { kind: kind, intent: kind, title: title, html: html, showFollowUps: false };
    if (extra) {
      Object.keys(extra).forEach(function (key) {
        base[key] = extra[key];
      });
    }
    return base;
  }

  function listItems(rows, label) {
    if (!rows || !rows.length) return "";
    return "<ul>" + rows.map(function (row) {
      var name = row.name || row.key || row.day || "";
      var count = row.count == null ? "" : String(row.count);
      return "<li>" + escapeHtml(label ? name + ": " + count : name) + "</li>";
    }).join("") + "</ul>";
  }

  function ownerMessageId() {
    ownerSeq += 1;
    var n = ownerSeq;
    var text = "";
    while (n > 0) {
      n -= 1;
      text = String.fromCharCode(97 + (n % 26)) + text;
      n = Math.floor(n / 26);
    }
    return "owner-" + text;
  }

  function decodeAttr(text) {
    return String(text || "")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  function ownerQuestionAttr(question) {
    return ' data-owner-question="' + escapeHtml(String(question || "").slice(0, 240)) + '"';
  }

  function ownerStateOf(html) {
    var match = String(html || "").match(/data-owner-state="([a-z-]+)"/);
    return match ? match[1] : "";
  }

  function ownerQuestionOf(html) {
    var match = String(html || "").match(/data-owner-question="([^"]*)"/);
    return match ? decodeAttr(match[1]) : "";
  }

  function ownerIdOf(html) {
    var match = String(html || "").match(/data-owner-id="(owner-[a-z]+)"/);
    return match ? match[1] : "";
  }

  function ownerCardMarkup(state, question, id) {
    var name = state || "required";
    var q = String(question || "").slice(0, 240);
    var safeId = /^owner-[a-z]+$/.test(id || "") ? id : "";
    var attr = ' data-owner-id="' + safeId + '"' + ownerQuestionAttr(q);
    var safe = escapeHtml(q);
    function row(label, action, secondary) {
      return '<div class="pi-owner-verify" data-owner-state="' + name + '"' + attr + ">" +
        '<button type="button" class="pi-owner-verify__primary" data-owner-verify="' + action + '" data-owner-question="' + safe + '">' + label + "</button>" +
        (secondary ? '<button type="button" class="pi-owner-verify__secondary" data-owner-verify="cancel">Not now</button>' : "") +
        "</div>";
    }
    if (name === "verified") {
      return "<p>Owner verified. Private analytics will be available after the next release.</p>" +
        '<div class="pi-owner-verify" data-owner-state="verified"' + attr + '><button type="button" class="pi-owner-verify__secondary" data-owner-verify="logout">Log out</button></div>';
    }
    if (name === "progress") return '<p class="answer-lead">Signing in</p><div class="pi-owner-verify" data-owner-state="progress"' + attr + "></div>";
    if (name === "interrupted") return '<p class="answer-lead">Sign-in was interrupted. Please try again.</p>' + row("Try again", "continue", false);
    if (name === "failed") return '<p class="answer-lead">Sign-in failed. No private figures were shown.</p>' + row("Continue with GitHub", "continue", false);
    if (name === "expired") return '<p class="answer-lead">Session expired. Verify again to continue.</p>' + row("Continue with GitHub", "continue", false);
    if (name === "cancelled") {
      return '<p class="answer-lead">Verification cancelled. No private figures were shown.</p><div class="pi-owner-verify" data-owner-state="cancelled"' + attr + "></div>";
    }
    if (name === "logout-pending") {
      return '<p class="answer-lead">Signing out</p><div class="pi-owner-verify" data-owner-state="logout-pending" aria-busy="true"' + attr + '><button type="button" class="pi-owner-verify__secondary" data-owner-verify="logout" disabled aria-disabled="true">Log out</button></div>';
    }
    if (name === "logout-failed") {
      return '<p class="answer-lead">Couldn\'t confirm sign-out. Please try again.</p><div class="pi-owner-verify" data-owner-state="logout-failed"' + attr + '><button type="button" class="pi-owner-verify__secondary" data-owner-verify="logout">Try again</button></div>';
    }
    if (name === "logout-unresolved") {
      return '<p class="answer-lead">Couldn\'t confirm sign-out. This page can no longer close the session.</p><div class="pi-owner-verify" data-owner-state="logout-unresolved"' + attr + "></div>";
    }
    if (name === "signed-out") {
      return '<p class="answer-lead">Signed out. Private figures stay hidden.</p><div class="pi-owner-verify" data-owner-state="signed-out"' + attr + "></div>";
    }
    return '<p class="answer-lead">Owner verification required</p>' +
      "<p>This information is available to the Portfolio owner only.</p>" +
      row("Continue with GitHub", "continue", true);
  }

  function assignOwner(msg, id, html) {
    var next = {};
    Object.keys(msg).forEach(function (key) { next[key] = msg[key]; });
    next.id = id;
    next.html = html;
    return next;
  }

  function reconcileOwnerMessages(messages, hash) {
    var list = Array.isArray(messages) ? messages.slice() : [];
    var text = String(hash || "");
    var returning = text.indexOf("#owner=") === 0 || text.indexOf("#owner-error=") === 0;
    var latestProgress = -1;
    list.forEach(function (msg, index) {
      if (msg && msg.role === "assistant" && ownerStateOf(msg.html) === "progress") latestProgress = index;
    });
    return list.map(function (msg, index) {
      if (!msg || msg.role !== "assistant") return msg;
      var state = ownerStateOf(msg.html);
      if (!state) return msg;
      var id = msg.id || ownerIdOf(msg.html) || ownerMessageId();
      var question = ownerQuestionOf(msg.html);
      if (state === "verified") return assignOwner(msg, id, ownerCardMarkup("required", question, id));
      if (state === "logout-pending" || state === "logout-failed") {
        return assignOwner(msg, id, ownerCardMarkup("logout-unresolved", question, id));
      }
      if (state === "progress" && !(returning && index === latestProgress)) {
        return assignOwner(msg, id, ownerCardMarkup("interrupted", question, id));
      }
      if (msg.id !== id || ownerIdOf(msg.html) !== id) return assignOwner(msg, id, ownerCardMarkup(state, question, id));
      return msg;
    });
  }

  function ownerTransition(messages, command) {
    var list = Array.isArray(messages) ? messages : [];
    var cmd = command || {};
    if (cmd.flight && cmd.attempt && cmd.flight !== cmd.attempt) {
      return { messages: list, accepted: false, reason: "stale" };
    }
    if (cmd.op === "start") {
      var busy = list.some(function (msg) { return msg && ownerStateOf(msg.html) === "progress"; });
      if (busy) return { messages: list, accepted: false, reason: "busy" };
      return { messages: list.map(function (msg) {
        if (!msg || msg.id !== cmd.id) return msg;
        return assignOwner(msg, cmd.id, ownerCardMarkup("progress", cmd.question || ownerQuestionOf(msg.html), cmd.id));
      }), accepted: true };
    }
    if (cmd.op === "set") {
      var found = false;
      var next = list.map(function (msg) {
        if (!msg || msg.id !== cmd.id) return msg;
        found = true;
        return assignOwner(msg, cmd.id, ownerCardMarkup(cmd.state, cmd.question || ownerQuestionOf(msg.html), cmd.id));
      });
      return { messages: next, accepted: found };
    }
    return { messages: list, accepted: false, reason: "ignored" };
  }

  function ownerVerifyResponse(question, state) {
    var id = ownerMessageId();
    return response("owner-verify", "Owner verification", ownerCardMarkup(state || "required", question, id), { messageId: id });
  }

  function ownerHoldResponse(question) {
    var id = ownerMessageId();
    return response("owner-verified", "Owner verified", ownerCardMarkup("verified", question || "", id), { messageId: id });
  }

  function formatOwnerAnalytics(payload) {
    var data = payload || {};
    if (data.prompt || data.events || data.sql) {
      return response("analytics-unavailable", "Portfolio insights", paragraph("That result cannot be shown."));
    }
    if (data.availability === "unsupported") {
      return response("analytics-unavailable", "Portfolio insights", paragraph(data.coverage || "That metric is not available from the recorded events."));
    }
    if (data.availability === "unavailable" || data.availability === "denied" || !data.availability) {
      return response("analytics-unavailable", "Portfolio insights", paragraph(data.coverage || "Portfolio analytics are not available for this session."));
    }
    if (data.projects) {
      var periodLabel = data.window && data.window.label ? data.window.label : "the selected period";
      var synthetic = data.countKind === "synthetic" || data.accuracy === "synthetic";
      var lead = data.availability === "empty"
        ? "No project preview opens were recorded for " + periodLabel + "."
        : (synthetic ? "Synthetic test data. " : "") + "Here are the most opened project previews for " + periodLabel + ":";
      var answer = paragraph(lead);
      if (data.projects.length) answer += "<h3 class=\"answer-heading\">Project Preview Opens</h3>" + listItems(data.projects, true);
      if (data.coverage) answer += '<p class="answer-meta">' + escapeHtml(data.coverage) + "</p>";
      if (synthetic) answer += paragraph("These figures are synthetic and were not read from visitor activity.");
      else if (data.countKind === "estimated") answer += paragraph("These counts are estimates.");
      answer = '<div role="status">' + answer + "</div>";
      var kind = synthetic ? "analytics-synthetic" : data.countKind === "estimated" ? "analytics-estimated" : "analytics-unavailable";
      return response(kind, "Portfolio insights", answer, { private: true, intent: "private-analytics" });
    }
    var period = data.period && data.period.label ? data.period.label : "";
    var lead = data.availability === "empty"
      ? "No matching events were recorded for " + (period || "that period") + "."
      : "Synthetic test data for " + (period || "the selected period") + ". These counts are not live visitor activity.";
    var body = paragraph(lead);
    if (data.availability === "synthetic" && data.count != null && !data.ranking && !data.items) {
      body += paragraph(String(data.count) + " recorded " + String(data.metric || "events").replace(/_/g, " ") + ".");
    }
    if (data.ranking && data.ranking.length) {
      body += "<h3 class=\"answer-heading\">Preview opens</h3>" + listItems(data.ranking, true);
    }
    if (data.items && data.items.length) {
      body += "<h3 class=\"answer-heading\">Counts</h3>" + listItems(data.items, true);
    }
    if (data.series && data.series.length && data.series.length <= 7) {
      body += "<h3 class=\"answer-heading\">Daily counts</h3>" + listItems(data.series, true);
    }
    if (data.availability !== "synthetic" && data.coverage) body += '<p class="answer-meta">' + escapeHtml(data.coverage) + "</p>";
    if (data.availability === "synthetic") {
      body += '<div class="pi-owner-verify" data-owner-state="verified"><button type="button" class="pi-owner-verify__secondary" data-owner-verify="logout">Log out</button></div>';
    }
    return response(data.availability === "synthetic" ? "analytics-synthetic" : "analytics-unavailable", "Portfolio insights", body);
  }

  /**
   * Pure routing decision. Side effects (navigation, events, model calls) stay in attach().
   * ctx.projects: portfolio project list. A loopback flag does not reveal analytics figures.
   */
  function classify(question, ctx) {
    ctx = ctx || {};
    var text = String(question || "").trim();
    if (!text) return { kind: "ignore" };
    if (isInjection(text)) {
      return { kind: "boundary", category: "Other", response: response("boundary", "How I can help", paragraph(BOUNDARY)) };
    }
    if (previewOpensIntent(text) || isAnalyticsAsk(text)) {
      var body = ctx.loopback
        ? "Portfolio analytics are not connected. An authenticated owner session is required before any figures can appear. There is no live data on this page."
        : "That figure is not available. This public assistant does not report visitor counts, unique people, or project-open totals.";
      return {
        kind: "analytics-unavailable",
        category: "Other",
        response: response("analytics-unavailable", "Portfolio insights", paragraph(body)),
      };
    }
    if (isPrivateSourceAsk(text)) {
      return {
        kind: "boundary",
        category: "Project Access",
        response: response(
          "boundary",
          "How I can help",
          paragraph(
            "I can't open private repositories, employer files, or unpublished source. I can help you explore the public portfolio. " +
              BOUNDARY
          )
        ),
      };
    }
    if (isOpenAsk(text)) {
      var project = matchProject(ctx.projects, text);
      if (!project) {
        return {
          kind: "unknown-project",
          category: "Project Access",
          response: response(
            "unknown-project",
            "Project",
            paragraph("I couldn't match that to a project on this portfolio. " + BOUNDARY)
          ),
        };
      }
      var slug = project.slug || (ctx.slugFor ? ctx.slugFor(project) : "");
      return {
        kind: "navigate",
        category: categoryFor(null, project),
        projectId: project.id,
        slug: slug,
        response: response(
          "navigate",
          project.displayTitle || project.name,
          paragraph(
            "Opening " +
              (project.displayTitle || project.name) +
              ". Public pages open directly. Preview-only and restricted projects stay on the existing project preview, with the same request-access step."
          )
        ),
      };
    }
    if (isOffDomain(text)) {
      if (ctx.priorOnDomain && isFollowUp(text)) return { kind: "converse", category: "Other" };
      return { kind: "boundary", category: "Other", response: response("boundary", "How I can help", paragraph(BOUNDARY)) };
    }
    return { kind: "curated", category: null };
  }

  function emphasise(escaped) {
    return String(escaped || "")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>");
  }

  function plainAnswerHtml(text, projects) {
    var clean = String(text || "")
      .replace(/<[^>]*>/g, "")
      .replace(/\u0000/g, "")
      .slice(0, 4000)
      .trim();
    if (!clean) return "";
    var body = clean
      .split(/\n{2,}/)
      .map(function (part) {
        var lines = String(part || "")
          .split(/\n/)
          .map(function (line) { return line.trim(); })
          .filter(Boolean);
        if (!lines.length) return "";
        if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
          return '<h3 class="answer-heading">' + emphasise(escapeHtml(lines[0].replace(/^#{1,3}\s+/, ""))) + "</h3>";
        }
        var listed = lines.every(function (line) { return /^([-*•]|\d+[.)])\s+/.test(line); });
        if (listed) {
          return "<ul>" + lines.map(function (line) {
            return "<li>" + emphasise(escapeHtml(line.replace(/^([-*•]|\d+[.)])\s+/, ""))) + "</li>";
          }).join("") + "</ul>";
        }
        return '<p class="answer-body">' + emphasise(escapeHtml(lines.join(" "))) + "</p>";
      })
      .join("");
    var links = [];
    (projects || []).forEach(function (project) {
      var name = project.displayTitle || project.name;
      if (!name || clean.toLowerCase().indexOf(String(name).toLowerCase()) === -1) return;
      var slug = project.slug || "";
      var href = project.href || (slug ? "Me.html#/project/" + slug : "");
      if (!href) return;
      links.push('<a class="answer-link" href="' + escapeHtml(href) + '">' + escapeHtml(name) + "</a>");
    });
    if (!links.length) return body;
    return body + '<div class="answer-links">' + links.join("") + "</div>";
  }

  function attach(window) {
    var doc = window.document;
    var memory = [];
    var turns = [];
    var modelMode = "pending";
    var probe;

    var COLLECT_TYPES = {
      portfolio_viewed: 1,
      project_card_opened: 1,
      project_preview_opened: 1,
      project_access_requested: 1,
      quick_prompt_selected: 1,
      chat_prompt_submitted: 1,
    };
    var COLLECT_SLUGS = {
      "tax-advice": 1,
      pathfinder: 1,
      "agent-os": 1,
      chatpwc: 1,
      "ai-design-system": 1,
      "ma-path": 1,
      pulse: 1,
      dcb: 1,
      "layout-studio": 1,
      "garmin-health-companion": 1,
      "ai-design-review": 1,
      "trainer-workspace": 1,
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

    function canonicalSlug(value) {
      if (COLLECT_SLUGS[value]) return value;
      return ID_TO_SLUG[value] || "";
    }
    var COLLECT_VIEWS = { chat: 1, library: 1, approach: 1, resume: 1, contact: 1, project: 1 };
    var COLLECT_SECTIONS = { about: 1, experience: 1, "ai-capabilities": 1, skills: 1, impact: 1 };
    var COLLECT_SOURCES = { load: 1, navigation: 1, card: 1, preview: 1, access: 1, quick_prompt: 1, composer: 1, server: 1 };
    var COLLECT_CATEGORIES = {
      "AI Design": 1,
      "Agent OS": 1,
      Pathfinder: 1,
      "Project Access": 1,
      Experience: 1,
      Skills: 1,
      "Independent Labs": 1,
      Other: 1,
    };
    var COLLECT_OUTCOMES = {
      submitted: 1,
      generated: 1,
      curated: 1,
      generic: 1,
      unverified: 1,
      quota: 1,
      timeout: 1,
      network: 1,
      unavailable: 1,
      boundary: 1,
    };
    var COLLECT_QUICK = {
      roleAndImpact: 1,
      process: 1,
      prototyping: 1,
      aiTrust: 1,
      labs: 1,
      recommend: 1,
      experience: 1,
      collaboration: 1,
      designSystem: 1,
      strengths: 1,
      pathfinder: 1,
      "agent-os": 1,
      "tax-advice": 1,
    };
    var lastView = "";
    var burst = {};

    function allowProps(props) {
      var allowed = {};
      var keys = ["category", "intent", "slug", "view", "section", "ms", "target", "status", "quickPrompt", "source", "outcome"];
      keys.forEach(function (key) {
        if (!props || props[key] == null || typeof props[key] === "object") return;
        if (key === "slug" && !canonicalSlug(props[key])) return;
        if (key === "section" && !COLLECT_SECTIONS[props[key]]) return;
        if (key === "quickPrompt" && !COLLECT_QUICK[props[key]]) return;
        allowed[key] = props[key];
      });
      return allowed;
    }

    function cleanCollect(name, props) {
      var src = props || {};
      var event = { v: 1, type: name };
      if (COLLECT_VIEWS[src.view]) event.view = src.view;
      if (COLLECT_SECTIONS[src.section]) event.section = src.section;
      var slug = canonicalSlug(src.slug) || (name === "portfolio_viewed" && src.view === "project" ? canonicalSlug(src.section) : "");
      if (slug) event.slug = slug;
      if (COLLECT_SOURCES[src.source]) event.source = src.source;
      if (COLLECT_CATEGORIES[src.category]) event.category = src.category;
      if (COLLECT_OUTCOMES[src.outcome]) event.outcome = src.outcome;
      if (COLLECT_QUICK[src.quickPrompt]) event.quickPrompt = src.quickPrompt;
      if (name === "portfolio_viewed" && !event.source) event.source = lastView ? "navigation" : "load";
      return event;
    }

    function duplicate(event) {
      if (event.type === "portfolio_viewed") {
        var key = (event.view || "") + "|" + (event.slug || "") + "|" + (event.section || "");
        if (key === lastView) return true;
        lastView = key;
        return false;
      }
      var id = [event.type, event.slug || "", event.quickPrompt || "", event.source || ""].join("|");
      if (burst[id]) return true;
      burst[id] = true;
      if (window.setTimeout) window.setTimeout(function () { delete burst[id]; }, 0);
      return false;
    }

    function sendCollect(event) {
      if (!PRODUCTION_ANALYTICS_ENABLED) return;
      var loc = window.location || {};
      var backend = backendChoice(loc.hostname, loc.search);
      var url = backend === "public"
        ? "https://portfolio-ai.michaelgeng0423.workers.dev/collect"
        : backend === "local"
          ? "http://127.0.0.1:8788/collect"
          : "";
      if (!url || typeof window.fetch !== "function") return;
      try {
        window.fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(event),
          keepalive: true,
        }).catch(function () {});
      } catch (err) {
        /* analytics must not break the conversation */
      }
    }

    function track(name, props) {
      if (!COLLECT_TYPES[name] && !/^[a-z_]+$/.test(name)) return;
      var collectable = COLLECT_TYPES[name] ? cleanCollect(name, props) : null;
      if (collectable && duplicate(collectable)) return;
      var event = { name: name, t: Date.now(), props: allowProps(collectable || props) };
      memory.push(event);
      if (memory.length > MAX_EVENTS) memory.shift();
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
      } catch (err) {
        /* storage unavailable; the in-memory buffer still covers this page */
      }
      if (collectable) sendCollect(collectable);
    }

    function context() {
      var loc = window.location;
      var params = new URLSearchParams(loc.search || "");
      var pk = window.PortfolioKnowledge;
      var slugs = window.WorkspaceApp && window.WorkspaceApp.PROJECT_ID_TO_SLUG;
      return {
        projects: pk && pk.projects ? pk.projects : [],
        loopback: loopbackHost(loc.hostname),
        fixture: params.get("pi-owner-fixture") === "1",
        backend: backendChoice(loc.hostname, loc.search),
        fault: params.get("pi-mock") || "",
        priorOnDomain: turns.length > 0 && !!turns[turns.length - 1].onDomain,
        slugFor: function (project) {
          if (project.slug) return project.slug;
          return slugs && slugs[project.id] ? slugs[project.id] : "";
        },
      };
    }

    function curated(question) {
      var pk = window.PortfolioKnowledge;
      if (!pk || typeof pk.getResponse !== "function") {
        return response("boundary", "How I can help", paragraph(BOUNDARY));
      }
      return pk.getResponse(question);
    }

    function quickPromptId(question) {
      var pk = window.PortfolioKnowledge;
      var list = pk && pk.suggestedPrompts ? pk.suggestedPrompts : [];
      var q = normalize(question);
      for (var i = 0; i < list.length; i++) {
        if (normalize(list[i].label) === q) return list[i].id || "prompt-" + i;
      }
      return "";
    }

    function remember(question, result, onDomain) {
      var next = pushTurn(turns, question, result, onDomain);
      turns.splice(0, turns.length);
      next.forEach(function (turn) { turns.push(turn); });
    }

    function ensureModel() {
      if (!context().loopback) {
        modelMode = "offline";
        return Promise.resolve(modelMode);
      }
      if (modelMode !== "pending") return Promise.resolve(modelMode);
      if (!probe) {
        var controller = typeof window.AbortController === "function" ? new window.AbortController() : null;
        var timer = window.setTimeout(function () {
          if (controller) controller.abort();
        }, 800);
        probe = window
          .fetch(HEALTH_URL, { signal: controller ? controller.signal : undefined })
          .then(function (res) {
            return res.json();
          })
          .then(function (data) {
            window.clearTimeout(timer);
            modelMode = data && (data.status === "simulated" || data.status === "configured") ? data.status : "unconfigured";
            return modelMode;
          })
          .catch(function () {
            window.clearTimeout(timer);
            modelMode = "offline";
            return modelMode;
          });
      }
      return probe;
    }

    function unavailable(fallback, lead) {
      return response("model-unavailable", fallback.title || "How I can help", paragraph(lead) + (fallback.html || ""));
    }

    function tryModel(question, fallback, finish, backend, token) {
      var controller = typeof window.AbortController === "function" ? new window.AbortController() : null;
      var timer = window.setTimeout(function () {
        if (controller) controller.abort();
      }, MODEL_TIMEOUT_MS);
      var prior = priorMessages(turns);
      var payload = backend === "public"
        ? publicAskBody(question, prior, token)
        : { question: String(question).slice(0, 800), prior: prior };
      window
        .fetch(endpointFor(backend), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller ? controller.signal : undefined,
        })
        .then(function (res) {
          return res.json().then(function (data) {
            return { ok: res.ok, status: res.status, data: data };
          });
        })
        .then(function (result) {
          window.clearTimeout(timer);
          var data = result.data || {};
          if (data.status === "unconfigured" || data.status === "disabled") {
            finish(fallback);
            return;
          }
          if (data.status === "boundary" || data.status === "generic" || isGenericNonAnswer(data.answer)) {
            var generic = isGenericNonAnswer(data.answer || GENERIC_HELP);
            if (generic) {
              finish(curatedFollowUp(question));
              return;
            }
            var boundary = response("boundary", "How I can help", paragraph(data.answer || BOUNDARY));
            remember(question, boundary, false);
            finish(boundary);
            return;
          }
          if (data.status === "unverified") {
            finish(unavailable(fallback, VERIFY_NOTE));
            return;
          }
          if (result.status === 429 || data.status === "quota") {
            finish(unavailable(fallback, data.reason === "day" ? DAY_NOTE : QUOTA_NOTE));
            return;
          }
          if (!result.ok || data.status === "invalid" || !data.answer) {
            finish(unavailable(fallback, UNAVAILABLE_NOTE));
            return;
          }
          var kind = data.status === "simulated" ? "model-simulated" : "model-draft";
          var note = kind === "model-simulated"
            ? paragraph("Simulated local draft. No model provider was called.")
            : '<p class="answer-meta">' + escapeHtml(AI_DISCLOSURE) + "</p>";
          var projects = window.PortfolioKnowledge && window.PortfolioKnowledge.projects;
          var spoken = response(kind, "Public portfolio", plainAnswerHtml(data.answer, projects) + note, { contextText: data.answer });
          remember(question, spoken, true);
          finish(spoken);
        })
        .catch(function (err) {
          window.clearTimeout(timer);
          var timedOut = err && err.name === "AbortError";
          finish(unavailable(fallback, timedOut ? TIMEOUT_NOTE : NETWORK_NOTE));
        });
    }

    function curatedFollowUp(question) {
      var priorText = turns.map(function (turn) { return turn.q + " " + turn.a; }).join(" ");
      var card = null;
      if (/agent\s*os|agentos/i.test(priorText) && window.PortfolioKnowledge && window.PortfolioKnowledge.getResponse) {
        card = window.PortfolioKnowledge.getResponse("What is Agent OS?");
      }
      if (card && card.html && !isGenericNonAnswer(card.html)) {
        var alreadyShown = /three-panel/i.test(priorText) && /role:\s*design lead/i.test(priorText);
        var body = alreadyShown
          ? paragraph(CURATED_FOLLOW_UP) + paragraph("AgentOS is PwC's agent workspace: agents, conversation and artefacts in one three-panel layout, with activity shown on demand.")
          : paragraph(CURATED_FOLLOW_UP) + card.html;
        var spoken = response("curated", card.title || "AgentOS", body, {
          contextText: alreadyShown
            ? "AgentOS is PwC's agent workspace: agents, conversation and artefacts in one three-panel layout, with activity shown on demand."
            : conversationalText({ html: card.html }),
        });
        remember(question, spoken, true);
        return spoken;
      }
      return response("boundary", "How I can help", paragraph(GENERIC_HELP));
    }

    function deliverMock(question, fallback, fault, finish) {
      var faults = {
        timeout: TIMEOUT_NOTE,
        network: NETWORK_NOTE,
        verify: VERIFY_NOTE,
        day: DAY_NOTE,
        quota: QUOTA_NOTE,
        fail: UNAVAILABLE_NOTE,
      };
      if (faults[fault]) {
        finish(unavailable(fallback, faults[fault]));
        return;
      }
      var prior = priorMessages(turns);
      var text = fault === "malformed"
        ? "<script>alert(1)</script>At PwC Australia's AI Centre of Excellence, Long has been the design lead on several enterprise AI products."
        : mockAnswer(question, prior);
      if (!text) {
        remember(question, fallback, true);
        finish(fallback);
        return;
      }
      var projects = window.PortfolioKnowledge && window.PortfolioKnowledge.projects;
      var spoken = response(
        "model-simulated",
        "Public portfolio",
        plainAnswerHtml(text, projects) + paragraph("Mock local draft. No model provider was called."),
        { contextText: text }
      );
      remember(question, spoken, true);
      finish(spoken);
    }

    function isStoredPrivate(msg) {
      if (!msg || msg.role !== "assistant") return false;
      if (msg.intent === "private-analytics") return true;
      var html = String(msg.html || "");
      return html.indexOf("Project Preview Opens") >= 0 || html.indexOf("Synthetic test data. Here are the most opened") >= 0;
    }

    function clearPrivateFigures() {
      var la = window.LandingAssistant;
      if (la && typeof la.clearPrivateAnalytics === "function") la.clearPrivateAnalytics();
    }

    function answer(question, cb) {
      var settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        cb(value);
      }
      var decision;
      try {
        decision = classify(question, context());
      } catch (err) {
        finish(curated(question));
        return;
      }
      if (decision.kind === "ignore") {
        finish(response("boundary", "How I can help", paragraph(BOUNDARY)));
        return;
      }
      var promptId = quickPromptId(question);
      if (promptId && !COLLECT_QUICK[promptId]) {
        var labelled = {
          "explore regulatory pathfinder": "pathfinder",
          "tell me about agentos": "agent-os",
          "tell me about tax advice ai": "tax-advice",
        };
        promptId = labelled[normalize(question)] || "";
      }
      if (promptId && COLLECT_QUICK[promptId]) {
        track("quick_prompt_selected", { quickPrompt: promptId, source: "quick_prompt", category: categoryFor(promptId, null) });
      } else {
        promptId = "";
      }
      if (decision.kind === "navigate" && window.WorkspaceApp && typeof window.WorkspaceApp.navigate === "function") {
        window.WorkspaceApp.navigate({ view: "project", project: decision.slug });
      }
      if (decision.kind === "analytics-unavailable" && !ownerBearer) {
        finish(ownerVerifyResponse(question));
        return;
      }
      if (decision.kind === "analytics-unavailable" && ownerBearer) {
        window.fetch(ownerService(window.location.hostname) + "/owner/session", {
          method: "GET",
          credentials: "omit",
          headers: { authorization: "Bearer " + ownerBearer },
        }).then(function (res) {
          return res.json().then(function (payload) {
            if (res.status !== 200 || !payload || payload.login !== "long0423" || !ownerBearer) {
              ownerBearer = "";
              clearPrivateFigures();
              finish(ownerVerifyResponse(question, payload && payload.stateName === "expired" ? "expired" : "required"));
              return;
            }
            if (!previewOpensIntent(question)) {
              finish(ownerHoldResponse(question));
              return;
            }
            var tokenAtRequest = ownerBearer;
            window.fetch(ownerService(window.location.hostname) + "/owner/analytics", {
              method: "POST",
              credentials: "omit",
              headers: { "content-type": "application/json", authorization: "Bearer " + tokenAtRequest },
              body: JSON.stringify({ question: question }),
            }).then(function (analytics) {
              return analytics.json().then(function (payload) {
                if (ownerBearer !== tokenAtRequest) {
                  finish({ discard: true });
                  return;
                }
                if (!analytics.ok) {
                  finish(formatOwnerAnalytics({ availability: "unavailable", coverage: "Portfolio analytics are not available for this session." }));
                  return;
                }
                finish(formatOwnerAnalytics(payload || {}));
              });
            }).catch(function () {
              finish(formatOwnerAnalytics({ availability: "unavailable", coverage: "The analytics result could not be checked." }));
            });
          });
        }).catch(function () {
          finish(ownerVerifyResponse(question, "failed"));
        });
        return;
      }
      if (decision.kind !== "curated" && decision.kind !== "converse") {
        track("chat_prompt_submitted", {
          category: decision.category || "Other",
          quickPrompt: promptId,
          source: promptId ? "quick_prompt" : "composer",
          outcome: "submitted",
        });
        track("chat_intent_classified", { intent: decision.kind, category: decision.category || "Other" });
        finish(decision.response);
        return;
      }

      var local =
        decision.kind === "converse"
          ? response("boundary", "How I can help", paragraph(BOUNDARY))
          : curated(question);
      var intent = local && local.intent ? local.intent : "unknown";
      var category = categoryFor(intent, null);
      track("chat_prompt_submitted", {
        category: category,
        quickPrompt: promptId,
        source: promptId ? "quick_prompt" : "composer",
        outcome: "submitted",
      });
      track("chat_intent_classified", { intent: String(intent), category: category });
      var ctxNow = context();
      var canModel = ctxNow.backend !== "disabled" && !promptId && (decision.kind === "converse" || decision.kind === "curated");
      if (!canModel) {
        remember(question, local, intent !== "unknown");
        finish(local);
        return;
      }
      if (ctxNow.backend === "mock") {
        deliverMock(question, local, ctxNow.fault, finish);
        return;
      }
      if (ctxNow.backend === "public") {
        var publicFallback = decision.kind === "converse" ? response("boundary", "How I can help", paragraph(BOUNDARY)) : local;
        acquireTurnstileToken(TURNSTILE_SITE_KEY).then(function (token) {
          if (!token) {
            finish(unavailable(publicFallback, VERIFY_NOTE));
            return;
          }
          tryModel(question, publicFallback, finish, "public", token);
        });
        return;
      }
      ensureModel().then(function (mode) {
        if (mode === "simulated" || mode === "configured") {
          var fallback = decision.kind === "converse" ? response("boundary", "How I can help", paragraph(BOUNDARY)) : local;
          tryModel(question, fallback, finish, "local");
          return;
        }
        remember(question, local, intent !== "unknown");
        finish(local);
      });
    }

    var visibleSince = 0;
    var activeView = "";

    function currentView() {
      var hash = window.location.hash || "#/";
      var library = hash.match(/^#\/library\/([a-z0-9-]+)/i);
      if (library) return { view: "library", section: library[1] };
      if (hash.indexOf("#/project/") === 0) return { view: "project", section: hash.split("/")[2] || "" };
      if (hash.indexOf("#/approach") === 0) return { view: "approach", section: "" };
      if (hash.indexOf("#/library") === 0) return { view: "library", section: "" };
      if (hash.indexOf("#/resume") === 0) return { view: "resume", section: "" };
      if (hash.indexOf("#/contact") === 0) return { view: "contact", section: "" };
      return { view: "chat", section: "" };
    }

    function flushDwell() {
      if (!visibleSince) return;
      var ms = Date.now() - visibleSince;
      visibleSince = 0;
      if (ms >= 1000) track("view_engaged", { view: activeView || "chat", ms: Math.round(ms) });
    }

    function markVisible() {
      var route = currentView();
      activeView = route.view;
      if (doc.visibilityState === "visible") visibleSince = Date.now();
      track("portfolio_viewed", { view: route.view, section: route.section });
      if (route.view === "library" && route.section) {
        track("library_section_opened", { view: "library", section: route.section });
      }
    }

    function init() {
      var ownerReturnUsed = false;
      var ownerFlight = 0;
      var ownerFlightSeq = 0;
      var ownerLogoutBearer = "";
      var ownerLogoutSeq = 0;
      var ownerLogoutOpen = false;
      try {
        var stored = window.sessionStorage.getItem(STORAGE_KEY);
        if (stored) memory = JSON.parse(stored).slice(-MAX_EVENTS);
      } catch (err) {
        memory = [];
      }
      markVisible();
      mountAiNotice(doc, window.location.hostname, window.location.search);
      mountOwnerControl(doc, window.location.hostname, window.location.search, window);
      reconcileStoredNow();
      completeOwnerReturn();
      window.addEventListener("hashchange", function () {
        flushDwell();
        markVisible();
      });
      doc.addEventListener("visibilitychange", function () {
        if (doc.visibilityState === "hidden") flushDwell();
        else visibleSince = Date.now();
      });
      if (window.history && typeof window.history.replaceState === "function" && !window.history.__piViewWrapped) {
        var replaceRoute = window.history.replaceState;
        window.history.replaceState = function () {
          var before = (window.location && window.location.hash) || "";
          var result = replaceRoute.apply(this, arguments);
          var after = (window.location && window.location.hash) || "";
          if (after !== before) {
            flushDwell();
            markVisible();
          }
          return result;
        };
        window.history.__piViewWrapped = true;
      }
      function beginOwnerFlight() {
        if (ownerFlight) return 0;
        ownerFlightSeq += 1;
        ownerFlight = ownerFlightSeq;
        return ownerFlight;
      }
      function endOwnerFlight(attempt) {
        if (ownerFlight === attempt) ownerFlight = 0;
      }
      function flightCurrent(attempt) {
        return !!(attempt && ownerFlight === attempt);
      }
      function readStoredChat() {
        try {
          var raw = window.sessionStorage.getItem("laChatState");
          if (raw) {
            var data = JSON.parse(raw);
            if (data && Array.isArray(data.messages)) {
              return { messages: data.messages, activeIntent: data.activeIntent || null };
            }
          }
        } catch (err) {
          /* fall through to the in-memory chat */
        }
        var la = window.LandingAssistant;
        if (la && la.chatState && Array.isArray(la.chatState.messages)) {
          return { messages: la.chatState.messages, activeIntent: la.chatState.activeIntent || null };
        }
        return { messages: [], activeIntent: null };
      }
      function commitOwner(messages, activeIntent) {
        var la = window.LandingAssistant;
        if (la && la.chatState) {
          la.chatState.messages = messages;
          if (activeIntent) la.chatState.activeIntent = activeIntent;
          if (typeof la.persist === "function") la.persist();
          if (typeof la.paintMessages === "function") la.paintMessages(messages);
          return;
        }
        try {
          window.sessionStorage.setItem("laChatState", JSON.stringify({
            messages: (messages || []).filter(function (msg) { return !isStoredPrivate(msg); }),
            activeIntent: activeIntent === "private-analytics" ? null : (activeIntent || null),
          }));
        } catch (err) {
          /* the next saved chat still has the previous messages */
        }
      }
      function reconcileStoredNow() {
        var stored = readStoredChat();
        var next = reconcileOwnerMessages(stored.messages, (window.location && window.location.hash) || "");
        var changed = false;
        for (var i = 0; i < next.length; i += 1) {
          if (next[i] !== stored.messages[i]) changed = true;
        }
        if (changed) commitOwner(next, stored.activeIntent);
      }
      function latestProgressId(messages) {
        var id = "";
        (messages || []).forEach(function (msg) {
          if (msg && msg.role === "assistant" && msg.id && ownerStateOf(msg.html) === "progress") id = msg.id;
        });
        return id;
      }
      function questionFor(messages, id) {
        var found = "";
        (messages || []).forEach(function (msg) {
          if (msg && msg.id === id) found = ownerQuestionOf(msg.html);
        });
        return found;
      }
      function armExpiry(expires, id, token, question) {
        var wait = Number(expires) - Date.now();
        if (!(wait >= 0 && wait < 20 * 60 * 1000) || typeof window.setTimeout !== "function") return;
        var scheduled = token;
        window.setTimeout(function () {
          if (ownerBearer !== scheduled) return;
          ownerBearer = "";
          clearPrivateFigures();
          var stored = readStoredChat();
          commitOwner(ownerTransition(stored.messages, { op: "set", id: id, state: "expired", question: question }).messages, stored.activeIntent);
        }, wait);
      }
      function settleOwnerMessage(id, state, question, attempt) {
        if (attempt && !flightCurrent(attempt)) return false;
        var stored = readStoredChat();
        var result = ownerTransition(stored.messages, { op: "set", id: id, state: state, question: question, attempt: attempt || 0, flight: attempt ? ownerFlight : 0 });
        if (!result.accepted) return false;
        commitOwner(result.messages, stored.activeIntent);
        return true;
      }
      function completeOwnerReturn() {
        if (ownerReturnUsed) return;
        var hash = String((window.location && window.location.hash) || "");
        if (hash.indexOf("#owner=") !== 0 && hash.indexOf("#owner-error=") !== 0) return;
        ownerReturnUsed = true;
        var failed = hash.indexOf("#owner-error=") === 0;
        var code = failed ? "" : decodeURIComponent(hash.slice("#owner=".length));
        if (window.history && window.history.replaceState) {
          window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
        }
        var stored = readStoredChat();
        var id = latestProgressId(stored.messages);
        var question = questionFor(stored.messages, id);
        var attempt = beginOwnerFlight();
        if (!id || failed || !code) {
          endOwnerFlight(attempt);
          if (id) settleOwnerMessage(id, "failed", question, 0);
          return;
        }
        window.fetch(ownerService(window.location.hostname) + "/owner/exchange", {
          method: "POST",
          credentials: "omit",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: code }),
        }).then(function (res) { return res.json(); }).then(function (result) {
          if (!flightCurrent(attempt)) return;
          if (!result || result.login !== "long0423" || !result.token) {
            endOwnerFlight(attempt);
            settleOwnerMessage(id, "failed", question, 0);
            return;
          }
          ownerBearer = result.token;
          endOwnerFlight(attempt);
          settleOwnerMessage(id, "verified", question, 0);
          armExpiry(result.expires, id, result.token, question);
        }).catch(function () {
          if (!flightCurrent(attempt)) return;
          endOwnerFlight(attempt);
          settleOwnerMessage(id, "failed", question, 0);
        });
      }
      doc.addEventListener("click", function (event) {
        var verify = event.target && event.target.closest ? event.target.closest("[data-owner-verify]") : null;
        if (!verify) return;
        event.preventDefault();
        var card = verify.closest(".pi-owner-verify");
        var cardState = card ? card.getAttribute("data-owner-state") || "" : "";
        var id = card ? card.getAttribute("data-owner-id") || "" : "";
        var pending = card ? card.getAttribute("data-owner-question") || "" : "";
        if (!pending) pending = verify.getAttribute("data-owner-question") || "";
        if (verify.getAttribute("data-owner-verify") === "logout") {
          if (cardState === "logout-pending" || ownerLogoutOpen) return;
          var token = ownerBearer || ownerLogoutBearer;
          ownerBearer = "";
          clearPrivateFigures();
          endOwnerFlight(ownerFlight);
          if (!token) {
            if (id) settleOwnerMessage(id, "logout-unresolved", pending, 0);
            return;
          }
          ownerLogoutBearer = token;
          ownerLogoutOpen = true;
          ownerLogoutSeq += 1;
          var logoutAttempt = ownerLogoutSeq;
          if (id) settleOwnerMessage(id, "logout-pending", pending, 0);
          var controller = typeof AbortController === "function" ? new AbortController() : null;
          var timer = 0;
          var finished = false;
          function finishLogout(state) {
            if (finished || logoutAttempt !== ownerLogoutSeq) return;
            finished = true;
            ownerLogoutOpen = false;
            if (timer && typeof window.clearTimeout === "function") window.clearTimeout(timer);
            if (state === "signed-out") ownerLogoutBearer = "";
            if (id) settleOwnerMessage(id, state, pending, 0);
          }
          if (controller && typeof window.setTimeout === "function") {
            timer = window.setTimeout(function () {
              controller.abort();
              finishLogout("logout-failed");
            }, 8000);
          }
          window.fetch(ownerService(window.location.hostname) + "/owner/logout", {
            method: "POST",
            credentials: "omit",
            headers: { "content-type": "application/json", authorization: "Bearer " + token },
            body: "{}",
            signal: controller ? controller.signal : undefined,
          }).then(function (res) {
            return res.json().then(function (body) {
              return { ok: !!res.ok, body: body };
            }, function () {
              return { ok: false, body: null };
            });
          }).then(function (result) {
            var body = result && result.body;
            var confirmed = !!(result && result.ok && body && body.status === "logged-out" && body.stateName === "signed-out");
            finishLogout(confirmed ? "signed-out" : "logout-failed");
          }).catch(function () {
            finishLogout("logout-failed");
          });
          return;
        }
        if (cardState === "verified" || cardState === "cancelled" || cardState === "progress" || cardState === "signed-out") return;
        if (verify.getAttribute("data-owner-verify") === "cancel") {
          if (id) settleOwnerMessage(id, "cancelled", pending, 0);
          return;
        }
        if (ownerFlight || !id) return;
        var attempt = beginOwnerFlight();
        var stored = readStoredChat();
        var started = ownerTransition(stored.messages, { op: "start", id: id, question: pending, attempt: attempt, flight: attempt });
        if (!started.accepted) {
          endOwnerFlight(attempt);
          return;
        }
        commitOwner(started.messages, stored.activeIntent);
        window.fetch(ownerService(window.location.hostname) + "/owner/hold", {
          method: "POST",
          credentials: "omit",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: pending }),
        }).then(function (res) { return res.json(); }).then(function (held) {
          if (!flightCurrent(attempt)) return;
          if (!held || !held.hold) {
            endOwnerFlight(attempt);
            settleOwnerMessage(id, "failed", pending, 0);
            return;
          }
          var back = new URL(window.location.href);
          back.hash = "";
          window.location.assign(ownerService(window.location.hostname) + "/owner/start?return=" + encodeURIComponent(back.origin + back.pathname + back.search) + "&hold=" + encodeURIComponent(held.hold));
        }).catch(function () {
          if (!flightCurrent(attempt)) return;
          endOwnerFlight(attempt);
          settleOwnerMessage(id, "failed", pending, 0);
        });
      });
      doc.addEventListener("click", function (event) {
        var node = event.target && event.target.closest ? event.target : null;
        if (!node || !node.closest) return;
        if (node.closest("#la-nav-new-chat, .la-chat__new")) turns = [];
        var projectLink = node.closest("[data-project-id]");
        if (projectLink) {
          track("project_card_opened", { slug: projectLink.getAttribute("data-project-id") || "", source: "card" });
        }
        var contact = node.closest("a[href]");
        if (contact) {
          var href = contact.getAttribute("href") || "";
          if (href.indexOf("mailto:") === 0) track("contact_clicked", { target: "email" });
          else if (href.indexOf("linkedin.com") !== -1) track("contact_clicked", { target: "linkedin" });
        }
        if (node.closest("#pa-contact")) {
          track("project_access_requested", { source: "access" });
        }
      });
      if (window.PortfolioAccess && !window.PortfolioAccess.__piWrapped) {
        var original = window.PortfolioAccess.open;
        window.PortfolioAccess.open = function (options) {
          options = options || {};
          track("project_preview_opened", { slug: options.slug || options.id || "", source: "preview" });
          return original.apply(this, arguments);
        };
        window.PortfolioAccess.__piWrapped = true;
      }
    }

    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
    else init();

    return { answer: answer, track: track, classify: classify, events: function () { return memory.slice(); } };
  }

  return {
    BOUNDARY: BOUNDARY,
    classify: classify,
    categoryFor: categoryFor,
    normalize: normalize,
    isFollowUp: isFollowUp,
    plainAnswerHtml: plainAnswerHtml,
    attach: attach,
    loopbackHost: loopbackHost,
    ownerService: ownerService,
    backendChoice: backendChoice,
    mockAnswer: mockAnswer,
    PRODUCTION_AI_ENABLED: PRODUCTION_AI_ENABLED,
    PRODUCTION_ANALYTICS_ENABLED: PRODUCTION_ANALYTICS_ENABLED,
    TURNSTILE_SITE_KEY: TURNSTILE_SITE_KEY,
    TURNSTILE_ACTION: TURNSTILE_ACTION,
    AI_DISCLOSURE: AI_DISCLOSURE,
    AI_BEFORE_NOTE: AI_BEFORE_NOTE,
    AI_INFO_NOTE: AI_INFO_NOTE,
    PRIVACY_NOTE: PRIVACY_NOTE,
    publicAskBody: publicAskBody,
    conversationalText: conversationalText,
    isGenericNonAnswer: isGenericNonAnswer,
    pushTurn: pushTurn,
    priorMessages: priorMessages,
    GENERIC_HELP: GENERIC_HELP,
    acquireTurnstileToken: acquireTurnstileToken,
    mountAiNotice: mountAiNotice,
    mountOwnerControl: mountOwnerControl,
    formatOwnerAnalytics: formatOwnerAnalytics,
    previewOpensIntent: previewOpensIntent,
    ownerVerifyResponse: ownerVerifyResponse,
    ownerHoldResponse: ownerHoldResponse,
    ownerCardMarkup: ownerCardMarkup,
    reconcileOwnerMessages: reconcileOwnerMessages,
    ownerTransition: ownerTransition,
    ownerStateOf: ownerStateOf,
  };
});
