// Lightweight GA4 diagnostic & product-growth telemetry for DrKard (G-DQ7QSFCFMM).
// Privacy-respecting: zero PII, zero cookies beyond GA4, capped error reporting.
(function () {
  if (window.__dkAnalyticsInit) return;
  window.__dkAnalyticsInit = true;

  // PostHog (open-source product analytics: funnels, retention, session replay, heatmaps).
  // Events go through our own Cloudflare Worker at e.drkard.com (ingest/), then to PostHog EU.
  // Empty key = PostHog off; GA4 keeps working either way.
  const PH_KEY = "phc_CD6SBS7eP5US7RziGa5Xw7Ai23na2kbuVyCtBWwYQnvx";
  if (PH_KEY) {
    // Official posthog-js loader stub, loading the library from our proxy.
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
    window.posthog.init(PH_KEY, {
      api_host: "https://e.drkard.com",
      ui_host: "https://eu.posthog.com",
      person_profiles: "identified_only", // anonymous visitors stay anonymous
      capture_pageview: "history_change",
      capture_pageleave: true,
      session_recording: { maskAllInputs: true },
    });
  }

  // One call, both tools: GA4 (gtag) and PostHog get the same event name and properties.
  function track(event, params) {
    try {
      if (typeof window.gtag === "function") window.gtag("event", event, params || {});
    } catch (_) {}
    try {
      if (PH_KEY && window.posthog) window.posthog.capture(event, params || {});
    } catch (_) {}
  }
  window.dkTrack = track;

  const path = location.pathname;
  const pageType =
    path === "/" ? "home" :
    path.startsWith("/topic/") ? "topic" :
    path.startsWith("/category/") ? "category" :
    path.startsWith("/specialties") ? "specialties" :
    path.startsWith("/amboss-alternative") ? "amboss_alternative" :
    "other";

  // 1. Detect AI / LLM & search referrals once per browser session.
  try {
    if (!sessionStorage.getItem("dk:ref_logged")) {
      sessionStorage.setItem("dk:ref_logged", "1");
      const ref = (document.referrer || "").toLowerCase();
      let aiSource = "";
      if (ref.includes("chatgpt.com") || ref.includes("chat.openai.com")) aiSource = "chatgpt";
      else if (ref.includes("claude.ai")) aiSource = "claude";
      else if (ref.includes("perplexity.ai")) aiSource = "perplexity";
      else if (ref.includes("gemini.google.com") || ref.includes("bard.google.com")) aiSource = "gemini";
      else if (ref.includes("copilot.microsoft.com")) aiSource = "copilot";
      else if (ref.includes("grok.com") || ref.includes("x.ai")) aiSource = "grok";
      if (aiSource) {
        track("ai_referral", { ai_source: aiSource, landing_path: path, page_type: pageType });
      }
    }
  } catch (_) {}

  // 2. Detect 404 pages automatically so broken inbound links show up in GA4.
  if (document.title.startsWith("Page not found")) {
    track("page_404", {
      broken_path: path + location.search,
      referrer_url: (document.referrer || "").slice(0, 200),
    });
  }

  // 3. Catch real-user JS errors (capped at 3 per pageview) to spot mobile/browser bugs.
  let errCount = 0;
  window.addEventListener("error", function (e) {
    if (errCount >= 3) return;
    errCount++;
    track("js_error", {
      error_message: String(e.message || "Script error").slice(0, 120),
      page_path: path,
      page_type: pageType,
    });
  });
  window.addEventListener("unhandledrejection", function (e) {
    if (errCount >= 3) return;
    errCount++;
    const msg = e.reason && (e.reason.message || String(e.reason));
    track("js_error", {
      error_message: ("Promise: " + String(msg || "rejected")).slice(0, 120),
      page_path: path,
      page_type: pageType,
    });
  });

  // 4. Active reading milestones on topic pages (30s and 120s visible tab time).
  if (pageType === "topic") {
    let activeSec = 0, sent30 = false, sent120 = false;
    const timer = setInterval(function () {
      if (document.visibilityState !== "visible") return;
      activeSec += 5;
      const slug = window.__SLUG || new URLSearchParams(location.search).get("t") || "";
      if (!slug) return;
      if (!sent30 && activeSec >= 30) {
        sent30 = true;
        track("engaged_read", { topic_slug: slug, read_seconds: 30 });
      } else if (!sent120 && activeSec >= 120) {
        sent120 = true;
        track("engaged_read", { topic_slug: slug, read_seconds: 120 });
        clearInterval(timer);
      }
    }, 5000);
  }

  // 5. Delegated study-feature & navigation interactions (helps identify high-value vs unused UI).
  document.addEventListener("click", function (e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const slug = window.__SLUG || new URLSearchParams(location.search).get("t") || "";

    // Homepage dialogs & specialty clicks
    const openBtn = t.closest("[data-open]");
    if (openBtn) {
      track("study_interaction", { action: "open_" + openBtn.dataset.open, page_type: pageType });
      return;
    }

    if (pageType !== "topic") return;

    if (t.closest("#t-hy")) {
      track("study_interaction", { action: "toggle_hy", topic_slug: slug });
    } else if (t.closest("#t-kx")) {
      track("study_interaction", { action: "toggle_exam", topic_slug: slug });
    } else if (t.closest("#expand")) {
      track("study_interaction", { action: "toggle_expand_all", topic_slug: slug });
    } else if (t.closest(".qz")) {
      track("study_interaction", { action: "table_quiz", topic_slug: slug });
    } else if (t.closest(".rq")) {
      track("study_interaction", { action: "rapid_quiz", topic_slug: slug });
    } else if (t.closest(".bm")) {
      track("study_interaction", { action: "bookmark_section", topic_slug: slug });
    } else if (t.closest(".nt")) {
      track("study_interaction", { action: "open_notes", topic_slug: slug });
    } else if (t.closest(".cite")) {
      track("study_interaction", { action: "cite_click", topic_slug: slug });
    } else if (t.closest("a.rx")) {
      track("study_interaction", { action: "doi_outbound", topic_slug: slug });
    } else if (t.closest(".term")) {
      track("study_interaction", { action: "glossary_open", topic_slug: slug });
    } else if (t.closest(".mcq .mo")) {
      const mo = t.closest(".mcq .mo");
      const mq = mo.closest(".mcq");
      if (mq && !mq.dataset.tracked) {
        mq.dataset.tracked = "1";
        track("mcq_answer", {
          topic_slug: slug,
          is_correct: String(+mo.dataset.i === +mq.dataset.a),
        });
      }
    } else if (t.closest(".calc .seg2 button")) {
      const c = t.closest(".calc");
      if (c && !c.dataset.tracked) {
        c.dataset.tracked = "1";
        track("calc_use", { topic_slug: slug });
      }
    }
  });

  document.addEventListener("change", function (e) {
    const c = e.target && e.target.closest && e.target.closest(".calc");
    if (c && !c.dataset.tracked) {
      c.dataset.tracked = "1";
      const slug = window.__SLUG || new URLSearchParams(location.search).get("t") || "";
      track("calc_use", { topic_slug: slug });
    }
  });
})();
