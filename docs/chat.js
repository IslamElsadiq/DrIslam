// DrKard assistant: a small chat that asks visitors what they need.
// Shared by the home and specialties pages. Replies come from the drkard-notify
// Worker (api.drkard.com/chat, Workers AI with a daily cap). Ratings go to /rate,
// reminder emails to /notify. The greeting's country comes from Cloudflare's
// same-origin /cdn-cgi/trace.
(() => {
  if (document.getElementById("dkchat")) return;
  const API = "https://api.drkard.com";
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const ss = { get: k => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#e5322d"/><path d="M10 8h6.2C21.6 8 25 11.2 25 16s-3.4 8-8.8 8H10z" fill="none" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"/></svg>';
  const css = `
#dkchat{--ci:light-dark(#18181b,#f2f2f3);--cc:light-dark(#fff,#131416);--cl:light-dark(#e4e4e7,#2a2b30);--cm:light-dark(#71717a,#8b8d94);--cs:light-dark(#f2f2f4,#1f2024);color-scheme:light dark;position:fixed;right:20px;bottom:20px;z-index:50;display:flex;flex-direction:column;align-items:flex-end;gap:14px;font:15px/1.5 Inter,system-ui,-apple-system,sans-serif;color:var(--ci)}
#dkchat [hidden]{display:none!important}
#dkchat button{font:inherit}
#dkchat .cl{all:unset;cursor:pointer;width:58px;height:58px;border-radius:50%;display:grid;place-items:center;background:#e5322d;color:#fff;box-shadow:0 12px 30px -10px rgba(229,50,45,.6);transition:transform .2s}
#dkchat .cl:hover{transform:scale(1.06)}
#dkchat .cl .lg svg{width:30px;height:30px;display:block}
#dkchat .cl .lg rect{fill:transparent}
#dkchat .cl .dn{display:none}
#dkchat .cl[aria-expanded="true"]{background:var(--ci);color:var(--cc);box-shadow:0 12px 30px -12px rgba(0,0,0,.5)}
#dkchat .cl[aria-expanded="true"] .lg{display:none}#dkchat .cl[aria-expanded="true"] .dn{display:block}
#dkchat .cl:focus-visible,#dkchat .cx:focus-visible{outline:2px solid var(--ci);outline-offset:3px}
#dkchat .pk{position:absolute;right:66px;bottom:8px;width:max-content;max-width:min(240px,calc(100vw - 110px));line-height:1.4;background:var(--cc);border-radius:16px 16px 4px 16px;padding:10px 14px;font-size:14px;box-shadow:0 0 0 1px var(--cl),0 14px 30px -16px rgba(0,0,0,.35);cursor:pointer;animation:dkpop .3s ease-out}
#dkchat .win{width:min(380px,calc(100vw - 32px));height:min(600px,calc(100dvh - 110px));display:flex;flex-direction:column;background:var(--cc);border-radius:22px;overflow:hidden;box-shadow:0 0 0 1px var(--cl),0 30px 70px -24px rgba(0,0,0,.45);transform-origin:bottom right;animation:dkpop .25s ease-out}
@keyframes dkpop{from{opacity:0;transform:translateY(10px) scale(.97)}}
#dkchat .hd{display:flex;align-items:center;gap:12px;padding:16px 14px 16px 18px;background:#141416;color:#fff}
#dkchat .hd svg{width:34px;height:34px;flex:none}
#dkchat .hd b{flex:1;font-size:16px;line-height:1.25;font-weight:600}
#dkchat .hd small{display:flex;align-items:center;gap:6px;font-weight:400;font-size:12.5px;color:#a1a1aa}
#dkchat .hd small i{width:7px;height:7px;border-radius:50%;background:#22c55e}
#dkchat .cx{all:unset;cursor:pointer;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;color:#d4d4d8}
#dkchat .cx:hover{background:rgba(255,255,255,.1);color:#fff}
#dkchat .log{flex:1;overflow-y:auto;padding:18px 16px 8px;display:flex;flex-direction:column;gap:8px;overscroll-behavior:contain}
#dkchat .m{max-width:84%;padding:10px 14px;font-size:14.5px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word;animation:dkpop .2s ease-out}
#dkchat .m.b{align-self:flex-start;background:var(--cs);border-radius:18px 18px 18px 6px}
#dkchat .m.u{align-self:flex-end;background:#18181b;color:#fff;border-radius:18px 18px 6px 18px}
@media (prefers-color-scheme:dark){#dkchat .m.u{background:#e5322d}}
#dkchat .typing{display:inline-flex;gap:4px;padding:14px}
#dkchat .typing i{width:6px;height:6px;border-radius:50%;background:var(--cm);animation:dkdot 1s infinite}
#dkchat .typing i:nth-child(2){animation-delay:.15s}#dkchat .typing i:nth-child(3){animation-delay:.3s}
@keyframes dkdot{0%,60%,100%{opacity:.3;transform:none}30%{opacity:1;transform:translateY(-3px)}}
#dkchat .chips{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;padding:4px 16px 10px}
#dkchat .chips button{all:unset;cursor:pointer;padding:8px 14px;border-radius:999px;font-size:14px;box-shadow:inset 0 0 0 1px var(--cl);background:var(--cc)}
#dkchat .chips button:hover{box-shadow:inset 0 0 0 1px var(--cm)}
#dkchat .card{align-self:stretch;border-radius:16px;box-shadow:inset 0 0 0 1px var(--cl);padding:12px 14px;font-size:14px}
#dkchat .stars{display:flex;gap:4px;margin-top:6px}
#dkchat .stars button{all:unset;cursor:pointer;color:var(--cl);padding:2px;border-radius:6px}
#dkchat .stars button svg{width:26px;height:26px;display:block}
#dkchat .stars button.on{color:#f59e0b}
#dkchat .stars button:focus-visible{outline:2px solid var(--ci)}
#dkchat .ef{display:flex;gap:6px;margin-top:8px;padding:4px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--cl)}
#dkchat .ef input{flex:1;min-width:0;border:0;outline:0;background:none;font:inherit;font-size:14px;color:var(--ci);padding:0 10px}
#dkchat .ef button{all:unset;cursor:pointer;height:32px;padding:0 14px;border-radius:999px;background:var(--ci);color:var(--cc);font-weight:600;font-size:13.5px}
#dkchat .note{font-size:12.5px;color:var(--cm);margin-top:6px}
#dkchat .note.err{color:#e5322d}
#dkchat .ft{padding:0 14px 14px}
#dkchat .pv{text-align:center;font-size:12px;color:var(--cm);margin:0 0 8px}
#dkchat .cmp{display:flex;align-items:flex-end;gap:8px;padding:6px 6px 6px 16px;border-radius:24px;box-shadow:inset 0 0 0 1.5px var(--cl)}
#dkchat .cmp:focus-within{box-shadow:inset 0 0 0 1.5px var(--cm)}
#dkchat .cmp textarea{flex:1;min-width:0;border:0;outline:0;resize:none;background:none;font:inherit;font-size:15px;line-height:1.45;color:var(--ci);padding:8px 0;max-height:110px}
#dkchat .send{all:unset;cursor:pointer;flex:none;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--ci);color:var(--cc)}
#dkchat .send:disabled{opacity:.35;cursor:default}
#dkchat .hp,#dkchat .vh{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
@media (max-width:480px){#dkchat{right:12px;bottom:12px}#dkchat .win{height:calc(100dvh - 96px)}}
@media print{#dkchat{display:none}}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.4 9.4l6-.7z"/></svg>';
  const el = document.createElement("aside");
  el.id = "dkchat"; el.setAttribute("aria-label", "DrKard assistant");
  el.innerHTML = `<div class="win" role="dialog" aria-labelledby="dkct" hidden>
  <div class="hd">${LOGO}<b id="dkct">DrKard Assistant<small><i></i>Tell us what you need</small></b><button class="cx" type="button" aria-label="Close chat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
  <div class="log" aria-live="polite"></div>
  <div class="chips"></div>
  <div class="ft"><p class="pv">Messages are read by the DrKard team. Don't share patient details.</p>
    <form class="cmp" novalidate><label class="vh" for="dkin">Message</label><textarea id="dkin" rows="1" placeholder="Write in any language…" maxlength="500"></textarea><input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="send" type="submit" aria-label="Send" disabled><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></form>
  </div>
</div>
<button class="cl" type="button" aria-label="Chat with DrKard" aria-expanded="false"><span class="lg">${LOGO}</span><svg class="dn" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  const win = $(".win"), cl = $(".cl"), log = $(".log"), chips = $(".chips"), form = $(".cmp"), input = $("#dkin"), send = $(".send");

  const state = ss.get("dk-chat-s") || { sid: Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(36).padStart(2, "0")).join("").slice(0, 20), msgs: [], replies: 0, rated: false };
  const save = () => ss.set("dk-chat-s", state);
  let hi = "Hi there! Thanks for visiting DrKard.";
  let ask = "What would you like DrKard to help you with?";
  const CHIPS = ["I'm studying for an exam", "I need a quick clinical reference", "I'm a dentist, pharmacist or nurse", "I have an idea"];

  const scroll = () => { log.scrollTop = log.scrollHeight; };
  function bubble(text, who){ const d = document.createElement("div"); d.className = "m " + who; d.textContent = text; log.appendChild(d); scroll(); return d; }
  function typing(){ const d = document.createElement("div"); d.className = "m b typing"; d.innerHTML = "<i></i><i></i><i></i>"; d.setAttribute("aria-label", "Typing"); log.appendChild(d); scroll(); return d; }
  function showChips(list){ chips.innerHTML = list.map(c => `<button type="button">${esc(c)}</button>`).join(""); }

  function render(){
    log.innerHTML = "";
    bubble(hi, "b"); bubble(ask, "b");
    state.msgs.forEach(m => bubble(m.content, m.role === "user" ? "u" : "b"));
    if (state.replies >= 2 && !state.rated) rateCard();
    if (state.rated && !ls.get("dk-signed")) remindCard();
    showChips(state.msgs.length ? [] : CHIPS);
  }

  function rateCard(){
    if ($(".rc")) return;
    const c = document.createElement("div"); c.className = "card rc";
    c.innerHTML = `How would you rate DrKard so far?<div class="stars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" aria-checked="false" aria-label="${n} star${n > 1 ? "s" : ""}" data-n="${n}">${STAR}</button>`).join("")}</div><p class="note" hidden></p>`;
    log.appendChild(c); scroll();
    const bs = [...c.querySelectorAll(".stars button")];
    bs.forEach(b => {
      b.addEventListener("mouseenter", () => bs.forEach(x => x.classList.toggle("on", +x.dataset.n <= +b.dataset.n)));
      b.addEventListener("click", async () => {
        const n = +b.dataset.n; bs.forEach(x => { x.classList.toggle("on", +x.dataset.n <= n); x.setAttribute("aria-checked", x === b); x.disabled = true; });
        const note = c.querySelector(".note");
        try {
          const r = await fetch(API + "/rate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sid: state.sid, stars: n }) });
          if (!(await r.json()).ok) throw 0;
          note.hidden = false; note.textContent = "Thanks for rating us!";
          state.rated = true; save();
          if (typeof gtag === "function") gtag("event", "chat_rating", { value: n });
          if (!ls.get("dk-signed")) setTimeout(remindCard, 500);
        } catch { note.hidden = false; note.className = "note err"; note.textContent = "Could not save. Please try again."; bs.forEach(x => x.disabled = false); }
      });
    });
    c.querySelector(".stars").addEventListener("mouseleave", () => { const on = bs.find(x => x.getAttribute("aria-checked") === "true"); bs.forEach(x => x.classList.toggle("on", on ? +x.dataset.n <= +on.dataset.n : false)); });
  }

  function remindCard(){
    if ($(".ec")) return;
    const c = document.createElement("form"); c.className = "card ec"; c.noValidate = true;
    c.innerHTML = `We add new articles every week. Want an email when something new is ready?<div class="ef"><label class="vh" for="dkem">Email address</label><input id="dkem" type="email" placeholder="you@example.com" autocomplete="email"><button type="submit">Remind me</button></div><p class="note" hidden></p>`;
    log.appendChild(c); scroll();
    c.addEventListener("submit", async e => {
      e.preventDefault();
      const em = c.querySelector("input"), b = c.querySelector("button"), note = c.querySelector(".note"), v = em.value.trim();
      note.hidden = false;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { note.className = "note err"; note.textContent = "Enter a valid email."; em.focus(); return; }
      b.disabled = true;
      try {
        const r = await fetch(API + "/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: v, website: form.website.value }) });
        const d = await r.json(); if (!d.ok) throw new Error(d.error);
        c.querySelector(".ef").hidden = true; note.className = "note"; note.textContent = "You're on the list. One email, no spam.";
        ls.set("dk-signed", "1");
        if (typeof gtag === "function") gtag("event", "generate_lead", { method: "chat_reminder" });
      } catch (err) { note.className = "note err"; note.textContent = (err?.message || "Something went wrong") + ". Please try again."; b.disabled = false; }
    });
  }

  async function sendMsg(text){
    text = text.trim().slice(0, 500); if (!text) return;
    chips.innerHTML = ""; input.value = ""; resize(); send.disabled = true;
    state.msgs.push({ role: "user", content: text }); save(); bubble(text, "u");
    const t = typing();
    let reply = "Thank you! Our team reads every message.";
    try {
      const r = await fetch(API + "/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sid: state.sid, messages: state.msgs.slice(-8), website: form.website.value }) });
      const d = await r.json(); if (d.ok && d.reply) reply = d.reply;
    } catch {}
    t.remove(); bubble(reply, "b");
    state.msgs.push({ role: "assistant", content: reply }); state.replies++; save();
    if (typeof gtag === "function" && state.replies === 1) gtag("event", "chat_started");
    if (state.replies === 2 && !state.rated) setTimeout(rateCard, 600);
  }

  function resize(){ input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 110) + "px"; send.disabled = !input.value.trim(); }
  input.addEventListener("input", resize);
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!send.disabled) sendMsg(input.value); } });
  form.addEventListener("submit", e => { e.preventDefault(); sendMsg(input.value); });
  chips.addEventListener("click", e => { const b = e.target.closest("button"); if (b) sendMsg(b.textContent); });

  let peek = null;
  function open(on){
    win.hidden = !on; cl.setAttribute("aria-expanded", on); cl.setAttribute("aria-label", on ? "Close chat" : "Chat with DrKard");
    peek?.remove(); peek = null;
    if (on) { ls.set("dk-chat-seen", "1"); scroll(); if (matchMedia("(hover:hover)").matches) input.focus({ preventScroll: true }); }
  }
  cl.addEventListener("click", () => open(win.hidden));
  $(".cx").addEventListener("click", () => { open(false); cl.focus(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !win.hidden) { open(false); cl.focus(); } });

  fetch("/cdn-cgi/trace").then(r => r.ok ? r.text() : "").then(t => {
    const cc = (t.match(/^loc=([A-Z]{2})$/m) || [])[1];
    if (!cc || cc === "XX" || cc === "T1") return;
    const flag = String.fromCodePoint(...[...cc].map(c => 0x1f1a5 + c.charCodeAt(0)));
    let name = cc; try { name = new Intl.DisplayNames(["en"], { type: "region" }).of(cc); } catch {}
    hi = `Hi ${flag} Thanks for visiting DrKard from ${name}!`;
    const first = log.querySelector(".m.b"); if (first) first.textContent = hi;
  }).catch(() => {});

  render();
  // A gentle nudge: a small preview bubble beside the logo, once per visitor.
  if (!ls.get("dk-chat-seen")) setTimeout(() => {
    if (!win.hidden) return;
    peek = document.createElement("div"); peek.className = "pk"; peek.textContent = ask;
    peek.addEventListener("click", () => open(true));
    el.appendChild(peek);
  }, 4000);

  window.dkChat = { open(text){ if (text && !state.msgs.length) { ask = text; render(); } open(true); } };
  if (window.dkChatPending) window.dkChat.open(window.dkChatPending);
})();
