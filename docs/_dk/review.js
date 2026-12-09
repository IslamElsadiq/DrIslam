/* One review queue across every topic: draws flashcards from the whole
   library, schedules them with the same Again / Hard / Good / Easy grading,
   and keeps a daily count. State lives in localStorage under dki:. */
(function () {
  'use strict';
  var DK = window.DK;
  if (!DK) return;
  var LS = DK.LS;
  var SRS = 'dki:srs', DAY = 'dki:rev', CFG = 'dki:cfg';

  var main = document.getElementById('dkr-main');
  var statsEl = document.getElementById('dkr-stats');
  var footEl = document.getElementById('dkr-foot');
  var progEl = document.getElementById('dkr-prog');
  var noteEl = document.getElementById('dkr-note');

  var srs = LS.get(SRS) || {};
  var cfg = LS.get(CFG) || { newPerDay: 30 };
  var today = new Date().toISOString().slice(0, 10);
  var day = LS.get(DAY) || { d: today, n: 0, nw: 0 };
  if (day.d !== today) { day = { d: today, n: 0, nw: 0 }; LS.set(DAY, day); }

  var topics = [], queue = [], cur = null, cache = {}, inflight = {}, shown = false;
  var session = { done: 0, total: 0 };

  function esc(s) { return DK.esc(s); }
  function seenOf(slug) { var v = LS.get('dki:seen:' + slug); return v || 0; }
  function knownSet(slug) {
    var set = {}, p = slug + '|';
    Object.keys(srs).forEach(function (k) { if (k.indexOf(p) === 0) set[k.slice(p.length)] = 1; });
    return set;
  }

  function buildQueue() {
    var now = Date.now();
    var due = [];
    Object.keys(srs).forEach(function (k) {
      var st = srs[k];
      if (!st || !st.d) return;
      if (st.d <= now) {
        var i = k.lastIndexOf('|');
        due.push({ slug: k.slice(0, i), idx: +k.slice(i + 1), kind: 'due', at: st.d });
      }
    });
    due.sort(function (a, b) { return a.at - b.at; });

    var order = topics.map(function (t, i) {
      return { slug: t[0], title: t[1], n: t[2], seen: seenOf(t[0]), i: i };
    });
    order.sort(function (a, b) { return (b.seen - a.seen) || (a.i - b.i); });

    var budget = Math.max(0, (cfg.newPerDay || 30) - day.nw);
    var fresh = [];
    for (var i = 0; i < order.length && budget > 0; i++) {
      var t = order[i], known = knownSet(t.slug), added = 0;
      for (var j = 0; j < t.n && budget > 0; j++) {
        if (known[j]) continue;
        fresh.push({ slug: t.slug, idx: j, kind: 'new' });
        budget--; added++;
        if (added >= 4) break;
      }
    }
    queue = due.concat(fresh);
    session.total = queue.length;
    session.done = 0;
  }

  function cardsFor(slug) {
    if (cache[slug]) return Promise.resolve(cache[slug]);
    if (!inflight[slug]) {
      inflight[slug] = fetch(DK.ROOT + 'topics/' + encodeURIComponent(slug) + '.json')
        .then(function (r) { if (!r.ok) throw new Error('topic ' + r.status); return r.json(); })
        .then(function (d) { cache[slug] = DK.cardsFor(d); return cache[slug]; });
    }
    return inflight[slug];
  }

  function titleOf(slug) {
    for (var i = 0; i < topics.length; i++) if (topics[i][0] === slug) return topics[i][1];
    return slug;
  }

  function stats() {
    var due = 0, fresh = 0;
    queue.forEach(function (q) { if (q.kind === 'due') due++; else fresh++; });
    statsEl.innerHTML =
      '<div class="dkr-stat"><b>' + due + '</b>due now</div>' +
      '<div class="dkr-stat"><b>' + fresh + '</b>new in queue</div>' +
      '<div class="dkr-stat"><b>' + day.n + '</b>reviewed today</div>' +
      '<div class="dkr-stat"><b>' + Object.keys(srs).length + '</b>cards in rotation</div>';
    var pct = session.total ? Math.round(session.done / session.total * 100) : 0;
    progEl.style.width = pct + '%';
  }

  function intervalHint(g) {
    var st = cur && srs[cur.slug + '|' + cur.idx];
    var i = st ? st.i : 0, e = st ? st.e : 2.5;
    var d;
    if (g === 'again') return '10 min';
    if (g === 'hard') d = i ? Math.max(1, i * 1.2) : 1;
    else if (g === 'good') d = i ? Math.max(1, i * e) : 1;
    else d = i ? Math.max(1, i * e * 1.3) : 4;
    return Math.round(d) + 'd';
  }

  function renderEmpty() {
    var next = null;
    Object.keys(srs).forEach(function (k) {
      var d = srs[k].d;
      if (d && d > Date.now() && (!next || d < next)) next = d;
    });
    var when = next ? new Date(next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    main.innerHTML =
      '<div class="dkr-card"><div class="dkr-empty">' +
        '<p style="font-size:34px;margin:0 0 6px">✓</p>' +
        '<p style="color:var(--dk-ink);font-weight:600;font-size:17px;margin:0 0 6px">Nothing due right now</p>' +
        '<p style="margin:0">' + (when ? 'The next card comes back ' + esc(when) + '.' : 'Grade some cards and they come back on schedule.') + '</p>' +
        '<p style="margin:14px 0 0">' + day.n + ' reviewed today · ' + Object.keys(srs).length + ' cards in rotation</p>' +
      '</div></div>';
  }

  function renderCard() {
    if (!cur) { renderEmpty(); stats(); return; }
    cardsFor(cur.slug).then(function (cards) {
      var c = cards[cur.idx];
      if (!c) {  /* the article changed under the saved index: drop the card */
        delete srs[cur.slug + '|' + cur.idx];
        LS.set(SRS, srs);
        next();
        return;
      }
      cur.card = c;
      var front = '<div class="dkr-card"><div class="dkr-src">' + esc(titleOf(cur.slug)) + ' · ' + esc(c.section || '') +
        (cur.kind === 'new' ? ' · new' : '') + '</div>' +
        '<div class="dkr-front">' + (c.front ? '<span style="display:block;font-size:13px;color:var(--dk-muted);font-weight:600;margin-bottom:6px">' + esc(c.front) + '</span>' : '') + esc(c.sub) + '</div>';
      if (shown) {
        front += '<div class="dkr-back">' + (c.backHtml || esc(c.backText)) + '</div></div>' +
          '<div class="dkr-actions">' +
            '<button type="button" data-g="again">Again<small>' + intervalHint('again') + '</small></button>' +
            '<button type="button" data-g="hard">Hard<small>' + intervalHint('hard') + '</small></button>' +
            '<button type="button" data-g="good">Good<small>' + intervalHint('good') + '</small></button>' +
            '<button type="button" data-g="easy">Easy<small>' + intervalHint('easy') + '</small></button>' +
          '</div>';
      } else {
        front += '</div><button type="button" class="dkr-show" data-show="1">Show answer <kbd>Space</kbd></button>';
      }
      main.innerHTML = front;
      stats();
    }).catch(function () {
      main.innerHTML = '<div class="dkr-card"><div class="dkr-empty">Could not load <b>' + esc(titleOf(cur.slug)) + '</b>.' +
        '<p><button class="dk-btn" type="button" data-skip="1">Skip this card</button></p></div></div>';
    });
  }

  function next() {
    shown = false;
    cur = queue.shift() || null;
    if (cur) session.done++;
    renderCard();
  }

  function grade(g) {
    if (!cur || !cur.card) return;
    var key = cur.slug + '|' + cur.idx;
    var st = srs[key] || { i: 0, e: 2.5, r: 0, d: 0, l: 0 };
    var base = st.i || 0, intv;
    if (g === 'again') { intv = 0; st.e = Math.max(1.3, st.e - 0.2); }
    else if (g === 'hard') { intv = base ? Math.max(1, base * 1.2) : 1; st.e = Math.max(1.3, st.e - 0.15); }
    else if (g === 'good') { intv = base ? Math.max(1, base * st.e) : 1; }
    else { intv = base ? Math.max(1, base * st.e * 1.3) : 4; st.e = Math.min(2.9, st.e + 0.15); }
    st.i = Math.round(intv * 10) / 10;
    st.r = (st.r || 0) + 1;
    st.l = Date.now();
    st.d = g === 'again' ? Date.now() + 10 * 60000 : Date.now() + Math.round(intv * 86400000);
    srs[key] = st;
    LS.set(SRS, srs);
    day.n++;
    if (cur.kind === 'new') day.nw++;
    LS.set(DAY, day);
    next();
  }

  function foot() {
    footEl.innerHTML =
      '<button class="dk-btn" type="button" data-act="anki">Export these cards to Anki</button>' +
      '<button class="dk-btn" type="button" data-act="new">New cards a day: ' + (cfg.newPerDay || 30) + '</button>' +
      '<button class="dk-btn" type="button" data-act="reset">Reset review history</button>';
  }

  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-g]');
    if (g) { grade(g.dataset.g); return; }
    if (e.target.closest('[data-show]')) { shown = true; renderCard(); return; }
    if (e.target.closest('[data-skip]')) { next(); return; }
    var a = e.target.closest('[data-act]');
    if (!a) return;
    var act = a.dataset.act;
    if (act === 'anki') {
      var cards = queue.filter(function (q) { return q.card || cache[q.slug]; }).map(function (q) {
        var list = cache[q.slug] || [];
        return list[q.idx];
      }).filter(Boolean);
      if (cur && cur.card) cards.unshift(cur.card);
      if (!cards.length) { DK.toast('Nothing in the queue to export yet.'); return; }
      DK.download('dr-islam-review-queue-anki.txt', DK.ankiText(cards, 'review_queue'), 'text/tab-separated-values');
      DK.toast('Exported ' + cards.length + ' cards. In Anki: File → Import, keep the tab separator.', 4200);
    }
    if (act === 'new') {
      var v = prompt('How many new cards a day?', String(cfg.newPerDay || 30));
      if (v == null) return;
      var n = parseInt(v, 10);
      if (!isFinite(n) || n < 0 || n > 500) { DK.toast('Enter a number between 0 and 500.'); return; }
      cfg.newPerDay = n; LS.set(CFG, cfg); foot(); buildQueue(); next();
    }
    if (act === 'reset') {
      if (!confirm('Forget the review history for every card?\n\nNotes, bookmarks and quiz scores are not touched.')) return;
      srs = {}; LS.set(SRS, srs);
      day = { d: today, n: 0, nw: 0 }; LS.set(DAY, day);
      buildQueue(); next(); foot();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (/INPUT|TEXTAREA/.test(e.target.tagName || '')) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (!shown) { e.preventDefault(); shown = true; renderCard(); }
      return;
    }
    var map = { '1': 'again', '2': 'hard', '3': 'good', '4': 'easy' };
    if (shown && map[e.key]) { e.preventDefault(); grade(map[e.key]); }
  });

  fetch(DK.DATA + 'cards.json').then(function (r) { return r.json(); }).then(function (list) {
    topics = list;
    var studied = list.filter(function (t) { return seenOf(t[0]); }).length;
    noteEl.textContent = list.length + ' topics · ' + list.reduce(function (n, t) { return n + t[2]; }, 0) +
      ' cards available · ' + studied + ' topics visited so far';
    foot();
    buildQueue();
    next();
  }).catch(function () {
    main.innerHTML = '<div class="dkr-card"><div class="dkr-empty">The card list did not load. Open the library once with a connection, then come back.</div></div>';
  });
})();
