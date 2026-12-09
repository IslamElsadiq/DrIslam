// Small feedback button on every page: content, design, feature ideas or bugs -> api.drkard.com/feedback.
(() => {
  if (document.getElementById("dkfb")) return;
  const css = `
#dkfb{position:fixed;left:16px;bottom:16px;z-index:40;font:14px/1.4 Inter,system-ui,sans-serif;color-scheme:light dark}
#dkfb .fbb{all:unset;box-sizing:border-box;cursor:pointer;width:34px;height:34px;border-radius:999px;display:grid;place-items:center;background:light-dark(rgba(255,255,255,.92),rgba(28,29,32,.92));color:light-dark(#8a8a93,#9a9aa3);box-shadow:0 0 0 1px light-dark(#e6e6ea,#2e2f33),0 4px 14px -8px rgba(0,0,0,.3);backdrop-filter:blur(8px);transition:color .15s,width .2s}
#dkfb .fbb:hover,#dkfb .fbb[aria-expanded=true]{color:light-dark(#0b0b0c,#f4f4f5)}
#dkfb .fbb:focus-visible{outline:2px solid #e5322d;outline-offset:2px}
#dkfb .fbbg{position:fixed;inset:0;z-index:90;background:rgba(10,10,12,.35);backdrop-filter:blur(2px)}#dkfb .fbbg[hidden]{display:none}
#dkfb .fbp{position:fixed;z-index:91;left:50%;top:50%;bottom:auto;right:auto;transform:translate(-50%,-50%);width:min(440px,calc(100vw - 32px));box-sizing:border-box;padding:20px;border-radius:18px;background:light-dark(#fff,#1b1c1f);color:light-dark(#0b0b0c,#f4f4f5);box-shadow:0 0 0 1px light-dark(#e6e6ea,#2e2f33),0 18px 40px -16px rgba(0,0,0,.35)}
#dkfb .fbp[hidden]{display:none}
#dkfb .fbh{display:flex;align-items:center;gap:8px;margin-bottom:6px}#dkfb .fbh svg{width:22px;height:22px}#dkfb b{font-weight:700;font-size:14.5px}
#dkfb p{margin:0 0 10px;font-size:13px;color:light-dark(#71717a,#a1a1aa)}
#dkfb .fbk{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
#dkfb .fbk button{all:unset;cursor:pointer;padding:4px 10px;border-radius:999px;font-size:12.5px;background:light-dark(#f4f4f5,#26272b);color:inherit}
#dkfb .fbk button[aria-pressed=true]{background:light-dark(#eef2ff,#1e2747);color:light-dark(#3b5bdb,#9fb4ff)}
#dkfb textarea{box-sizing:border-box;width:100%;min-height:110px;resize:vertical;padding:9px 10px;border-radius:10px;border:1px solid light-dark(#e4e4e7,#33343a);background:transparent;color:inherit;font:inherit;font-size:13.5px}
#dkfb textarea:focus{outline:none;border-color:light-dark(#a5b4fc,#4c5ea8)}
#dkfb .fbr{display:flex;align-items:center;justify-content:space-between;margin-top:10px;gap:8px}
#dkfb .fbr small{font-size:12px;color:light-dark(#71717a,#a1a1aa)}
#dkfb .fbs{all:unset;cursor:pointer;padding:6px 14px;border-radius:999px;font-size:13px;font-weight:600;background:light-dark(#f4f4f5,#26272b)}
#dkfb .fbs:hover{background:light-dark(#e9e9ec,#303136)}
#dkfb .fbs:disabled{opacity:.5;cursor:default}
#dkfb.inf{position:relative;left:auto;bottom:auto;z-index:auto}
#dkfb.inf .fbb{width:46px;height:46px;color:light-dark(#0b0b0c,#f4f4f5)}
#dkfb.inf .fbb svg{width:20px;height:20px}
@media print{#dkfb{display:none}}
body.sliding #dkfb{display:none}`;
  const icon = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/></svg>';
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const el = document.createElement("div"); el.id = "dkfb";
  el.innerHTML = `<div class="fbbg" hidden></div><div class="fbp" id="dkfbp" role="dialog" aria-label="Send feedback" hidden><div class="fbh"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#e5322d"/><path d="M10 8h6.2C21.6 8 25 11.2 25 16s-3.4 8-8.8 8H10z" fill="none" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"/></svg><b>DrKard</b></div><p>What should we fix or build next? Every note is read.</p>
    <label for="dkfbt" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Your feedback</label>
    <textarea id="dkfbt" maxlength="2000" placeholder="What did you notice?"></textarea>
    <div class="fbr"><small role="status"></small><button type="button" class="fbs">Send</button></div></div>
    <button type="button" class="fbb" aria-label="Send feedback" title="Feedback" aria-expanded="false" aria-controls="dkfbp">${icon}</button>`;
  // On topic pages, sit with the other floating buttons on the right.
  const fabs = document.getElementById("fabs");
  if (fabs){ el.classList.add("inf"); el.querySelector(".fbb").classList.add("fab"); el.querySelector(".fbb").dataset.tip = "Feedback"; el.querySelector(".fbb").removeAttribute("title"); fabs.insertBefore(el, fabs.querySelector("#fabV") || fabs.firstChild); }
  else document.body.appendChild(el);
  const pop = el.querySelector(".fbp"), btn = el.querySelector(".fbb"), ta = el.querySelector("textarea"), msg = el.querySelector("small"), send = el.querySelector(".fbs");
  const bg = el.querySelector(".fbbg"); bg.onclick = () => show(false);
  const show = on => { pop.hidden = !on; bg.hidden = !on; btn.setAttribute("aria-expanded", on); if (on) ta.focus(); };
  btn.onclick = () => show(pop.hidden);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden){ show(false); btn.focus(); } });
  document.addEventListener("click", e => { if (!pop.hidden && !el.contains(e.target)) show(false); });
  send.onclick = async () => {
    const text = ta.value.trim(); if (text.length < 2){ msg.textContent = "Write a few words first."; ta.focus(); return; }
    const kind = "Note";
    const slug = (location.pathname.split("/").filter(Boolean).pop() || "home").toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 120) || "home";
    send.disabled = true; msg.textContent = "Sending…";
    try {
      const r = await fetch("https://api.drkard.com/feedback", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, section: "site-feedback", quote: `${kind} · ${location.pathname}`, comment: text, type: "other" }) });
      const d = await r.json().catch(() => ({}));
      if (!d.ok) throw 0;
      ta.value = ""; msg.textContent = "Thanks! We read every note."; setTimeout(() => { show(false); msg.textContent = ""; }, 1800);
    } catch { msg.textContent = "Couldn't send. Try again."; }
    send.disabled = false;
  };
})();
