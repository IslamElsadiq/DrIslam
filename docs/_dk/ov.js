/* DrIslam overlay: toolbar, full-text search, print, Anki export, progress
   save/restore, offline cache. Injected into docs/ pages by build_pages.py;
   site/ (the capture) is never modified. */
(function () {
  'use strict';
  var SELF = document.currentScript || document.querySelector('script[src*="_dk/ov.js"]');
  if (!SELF) return;
  var BASE = new URL('.', SELF.src).href;        /* .../<site>/_dk/ */
  var ROOT = new URL('../', BASE).href;          /* .../<site>/ */
  var DATA = BASE + 'data/';
  var SLUG = window.__SLUG || (function () {
    var m = location.pathname.match(/\/topic\/([^\/]+)\/?$/);
    return m ? decodeURIComponent(m[1]) : '';
  })();

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var LS = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* ---------- text helpers that mirror the article renderer ---------- */
  function stripCite(s) { return String(s == null ? '' : s).replace(/\s*\{[\d,\s\u2013-]+\}/g, ''); }
  function plain(s) {
    return stripCite(s)
      .replace(/\[\[(.+?)(?:\|(.+?))?\]\]/g, function (m, a, b) { return b || a; })
      .replace(/==|\^\^|\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function inline(s) {
    return esc(stripCite(s))
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/==(.+?)==/g, '<mark>$1</mark>')
      .replace(/\^\^(.+?)\^\^/g, '<u>$1</u>')
      .replace(/\[\[(.+?)(?:\|(.+?))?\]\]/g, function (m, a, b) { return b || a; });
  }

  /* ---------- flashcards, derived the same way the Study panel does ---------- */
  function cardsFor(d) {
    var out = [];
    (d.sections || []).forEach(function (sec) {
      (sec.blocks || []).forEach(function (b) {
        if (b.table) {
          var t = b.table;
          (t.rows || []).forEach(function (r) {
            if (r.group || !r.cells || !r.cells.length) return;
            out.push({
              front: plain(t.title || sec.title),
              sub: plain(r.label || ''),
              backHtml: r.cells.map(function (c, j) {
                var col = (t.cols || [])[j] || '';
                var head = (t.cols && t.cols.length > 1 && col) ? '<small>' + esc(col) + '</small> ' : '';
                return head + '<span>' + inline(c) + '</span>';
              }).join('<br>'),
              backText: r.cells.map(function (c, j) {
                var col = (t.cols || [])[j] || '';
                return ((t.cols && t.cols.length > 1 && col) ? col + ': ' : '') + plain(c);
              }).join('\n'),
              section: plain(sec.title),
              kind: 'table'
            });
          });
        } else if (b.rapid) {
          var rp = b.rapid;
          (rp.rows || []).forEach(function (row) {
            out.push({
              front: plain(rp.title || sec.title),
              sub: plain(row[0] || ''),
              backHtml: '<span>' + inline(row[1] || '') + '</span>',
              backText: plain(row[1] || ''),
              section: plain(sec.title),
              kind: 'rapid'
            });
          });
        }
      });
    });
    return out;
  }

  /* ---------- toast ---------- */
  var toastEl = null, toastTimer = null;
  function toast(msg, ms) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'dktoast'; toastEl.hidden = true; document.body.appendChild(toastEl); }
    toastEl.innerHTML = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, ms || 3200);
  }

  /* ---------- full-text search over the article JSON ---------- */
  var Search = (function () {
    var meta = null, shards = {}, txt = {}, topics = null, pending = {};
    function json(url) {
      if (pending[url]) return pending[url];
      pending[url] = fetch(url, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error(url + ' ' + r.status);
        return r.json();
      }).catch(function (e) {
        /* a failed load must not be remembered: the next search retries it */
        delete pending[url];
        throw e;
      });
      return pending[url];
    }
    function metaLoad() { if (!meta) meta = json(DATA + 'meta.json'); return meta; }
    function topicsLoad() { if (!topics) topics = json(DATA + 'topics.json'); return topics; }
    function keyOf(tok) { var c = tok.charAt(0); return /[a-z0-9]/.test(c) ? c : '_'; }
    function shard(k) {
      if (!shards[k]) {
        shards[k] = json(DATA + 'idx/' + k + '.json').catch(function () { delete shards[k]; return {}; });
      }
      return shards[k];
    }
    function txtShard(n) {
      if (!txt[n]) {
        txt[n] = json(DATA + 'txt/' + n + '.json').catch(function () { delete txt[n]; return []; });
      }
      return txt[n];
    }
    function b64(s) {
      var bin = atob(s), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    }
    function decode(s) {
      var u = b64(s), out = [], v = 0, shift = 0, cur = 0;
      for (var i = 0; i < u.length; i++) {
        var b = u[i];
        v |= (b & 0x7f) << shift;
        if (b & 0x80) { shift += 7; }
        else { cur += v; out.push(cur); v = 0; shift = 0; }
      }
      return out;
    }
    function tokens(q) {
      var seen = {}, out = [];
      String(q).toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').forEach(function (t) {
        if (t.length >= 2 && !seen[t]) { seen[t] = 1; out.push(t); }
      });
      return out;
    }
    function postingsFor(table, tok) {
      var exact = table[tok];
      if (exact) return decode(exact);
      var out = [], hits = 0;
      for (var k in table) {
        if (k.indexOf(tok) === 0) { out = out.concat(decode(table[k])); if (++hits >= 40) break; }
      }
      return out;
    }
    /* Titles win outright: if any topic title contains every word of the query, only
       those topics are returned and the article text is not searched at all. */
    function titleHits(toks, list, limit) {
      var out = [];
      (list || []).forEach(function (tp, i) {
        var ttl = String((tp && tp[1]) || '').toLowerCase();
        if (!ttl) return;
        for (var k = 0; k < toks.length; k++) { if (ttl.indexOf(toks[k]) < 0) return; }
        out.push({ t: i, slug: tp[0], title: tp[1], cat: tp[2] || [], sec: '', sectionTitle: '', text: '', score: 1000, byTitle: true });
      });
      if (limit && out.length > limit) out = out.slice(0, limit);
      return out;
    }
    function search(q, opts) {
      opts = opts || {};
      var toks = tokens(q);
      if (!toks.length) return Promise.resolve({ tier: 'text', hits: [] });
      var need = toks.length;
      return Promise.all([metaLoad(), topicsLoad()].concat(toks.map(function (t) { return shard(keyOf(t)); }))).then(function (res) {
        meta = res[0]; topics = res[1];
        var titles = titleHits(toks, topics, opts.limit ? opts.limit * 4 : 200);
        if (titles.length) return { tier: 'title', hits: titles };
        var tables = res.slice(2);
        var counts = {};
        toks.forEach(function (t, i) {
          var l = postingsFor(tables[i], t) || [];
          var seen = {};
          l.forEach(function (id) { if (!seen[id]) { seen[id] = 1; counts[id] = (counts[id] || 0) + 1; } });
        });
        var ids = Object.keys(counts);
        if (!ids.length) return { tier: 'text', hits: [] };
        var hits = ids.map(function (id) { return { id: +id, n: counts[id] }; });
        var anyAnd = hits.some(function (h) { return h.n === need; });
        if (anyAnd) hits = hits.filter(function (h) { return h.n === need; });
        var max = opts.limit ? opts.limit * 8 : 240;
        hits.sort(function (a, b) { return b.n - a.n || a.id - b.id; });
        hits = hits.slice(0, max);
        var shardSize = meta.shard || 700;
        var want = {};
        hits.forEach(function (h) { want[Math.floor(h.id / shardSize)] = 1; });
        return Promise.all(Object.keys(want).map(function (n) { return txtShard(n); })).then(function (parts) {
          var bySec = {};
          parts.forEach(function (list) { (list || []).forEach(function (row) { bySec[row[1]] = row; }); });
          var out = [];
          hits.forEach(function (h) {
            var row = bySec[h.id];
            if (!row) return;
            var tIdx = row[0], secId = row[2], secTitle = row[3], text = row[4] || '';
            var tp = topics[tIdx] || ['', '', []];
            var score = h.n * 100;
            var lowSec = String(secTitle).toLowerCase(), lowTop = String(tp[1]).toLowerCase();
            toks.forEach(function (t) {
              if (lowSec.indexOf(t) >= 0) score += 30;
              if (lowTop.indexOf(t) >= 0) score += 20;
            });
            out.push({ t: tIdx, slug: tp[0], title: tp[1], cat: tp[2] || [], sec: secId, sectionTitle: secTitle, text: text, score: score });
          });
          out.sort(function (a, b) { return b.score - a.score; });
          return { tier: 'text', hits: out };
        });
      });
    }
    function snippet(hit, toks) {
      var text = hit.text || '';
      var low = text.toLowerCase();
      var at = -1;
      (toks || []).some(function (t) { at = low.indexOf(t); return at >= 0; });
      if (at < 0) at = 0;
      var start = Math.max(0, at - 70), end = Math.min(text.length, at + 150);
      var frag = (start > 0 ? '\u2026' : '') + text.slice(start, end) + (end < text.length ? '\u2026' : '');
      var safe = esc(frag);
      (toks || []).forEach(function (t) {
        safe = safe.replace(new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>');
      });
      return safe;
    }
    return { search: search, snippet: snippet, tokens: tokens };
  })();

  function topicUrl(slug, sec) {
    return ROOT + 'topic/' + encodeURIComponent(slug) + '/' + (sec ? '#s-' + encodeURIComponent(sec) : '');
  }

  /* ---------- search dialog ---------- */
  var dlg = null, dlgInput = null, dlgRes = null, dlgTimer = null, dlgSeq = 0;
  var HINT = 'Looks at the topic titles first. If no title matches, it searches the full text of every article and shows the topic and section of each hit.';

  function buildDialog() {
    if (dlg) return dlg;
    dlg = document.createElement('div');
    dlg.className = 'dkdlg';
    dlg.id = 'dks';
    dlg.hidden = true;
    dlg.innerHTML =
      '<div class="dk-panel" role="dialog" aria-modal="true" aria-label="Search every article">' +
        '<div class="dk-phead"><h2>Search every article</h2>' +
          '<button class="dk-x" type="button" aria-label="Close search">&times;</button></div>' +
        '<div class="dk-find"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
          '<input id="dksq" type="search" placeholder="A topic title, or a word from inside the articles" autocomplete="off" spellcheck="false" aria-label="Search the articles"></div>' +
        '<div class="dk-res" id="dksr"><p class="dk-empty">' + HINT + '</p></div>' +
      '</div>';
    document.body.appendChild(dlg);
    dlgInput = $('#dksq', dlg);
    dlgRes = $('#dksr', dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeSearch(); });
    $('.dk-x', dlg).addEventListener('click', closeSearch);
    dlgInput.addEventListener('input', function () {
      clearTimeout(dlgTimer);
      var v = dlgInput.value;
      dlgTimer = setTimeout(function () { runSearch(v); }, 180);
    });
    dlgInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(dlgTimer); runSearch(dlgInput.value); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !dlg.hidden) { e.stopPropagation(); closeSearch(); }
    }, true);
    return dlg;
  }

  function openSearch(q) {
    buildDialog();
    dlg.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    if (q != null) { dlgInput.value = q; runSearch(q); }
    setTimeout(function () { dlgInput.focus(); dlgInput.select(); }, 30);
  }
  function closeSearch() {
    if (!dlg) return;
    dlg.hidden = true;
    document.documentElement.style.overflow = '';
  }

  function runSearch(q) {
    var toks = Search.tokens(q);
    if (!toks.length) { dlgRes.innerHTML = '<p class="dk-empty">' + HINT + '</p>'; return; }
    var seq = ++dlgSeq;
    dlgRes.innerHTML = '<p class="dk-empty">Searching\u2026</p>';
    Search.search(q, { limit: 40 }).then(function (res) {
      if (seq !== dlgSeq) return;
      var hits = (res && res.hits) || [];
      if (!hits.length) {
        dlgRes.innerHTML = '<p class="dk-empty">No topic title or article text matches <b>' + esc(q) + '</b>. Check the spelling, or try a shorter word.</p>';
        return;
      }
      if (res.tier === 'title') {
        var thtml = '<p class="dk-count">' + hits.length + ' topic' + (hits.length === 1 ? '' : 's') + ' match in the title</p>';
        hits.forEach(function (h) {
          thtml += '<div class="dk-topic"><a href="' + topicUrl(h.slug) + '">' + esc(h.title) + '</a>' +
            (h.cat.length ? '<small>' + esc(h.cat.join(' \u00b7 ')) + '</small>' : '') + '</div>';
        });
        dlgRes.innerHTML = thtml;
        return;
      }
      var groups = [], index = {};
      hits.forEach(function (h) {
        if (!index[h.t]) { index[h.t] = { title: h.title, slug: h.slug, cat: h.cat, hits: [] }; groups.push(index[h.t]); }
        if (index[h.t].hits.length < 4) index[h.t].hits.push(h);
      });
      var shown = groups.slice(0, 12);
      var html = '<p class="dk-count">' + hits.length + (hits.length >= 320 ? '+' : '') + ' section' + (hits.length === 1 ? '' : 's') +
        ' in ' + groups.length + ' topic' + (groups.length === 1 ? '' : 's') + '</p>';
      shown.forEach(function (g) {
        html += '<div class="dk-topic"><a href="' + topicUrl(g.slug) + '">' + esc(g.title) + '</a>' +
          (g.cat.length ? '<small>' + esc(g.cat.join(' \u00b7 ')) + '</small>' : '') + '</div>';
        g.hits.forEach(function (h) {
          html += '<a class="dk-hit" href="' + topicUrl(g.slug, h.sec) + '"><b>' + esc(h.sectionTitle || 'Section') + '</b><span>' +
            Search.snippet(h, toks) + '</span></a>';
        });
      });
      if (groups.length > shown.length) {
        html += '<p class="dk-count">' + (groups.length - shown.length) + ' more topics match. Add a word to narrow it down.</p>';
      }
      dlgRes.innerHTML = html;
    }).catch(function (err) {
      if (seq !== dlgSeq) return;
      dlgRes.innerHTML = '<p class="dk-empty">The search index did not load (' + esc(err.message) + '). Check the connection and try again.</p>';
    });
  }

  /* ---------- home page: add body hits to the site's own suggestion list ---------- */
  function wireHomeSearch() {
    var q = document.getElementById('q'), sugg = document.getElementById('sugg');
    if (!q || !sugg) return;
    var timer = null, last = [];
    q.addEventListener('input', function () {
      clearTimeout(timer);
      var v = q.value.trim();
      $$('.dk-sugg', sugg).forEach(function (n) { n.remove(); });
      if (v.length < 2) { last = []; return; }
      timer = setTimeout(function () {
        Search.search(v, { limit: 6 }).then(function (res) {
          if (q.value.trim() !== v) return;
          var hits = (res && res.hits) || [];
          last = res && res.tier === 'title' ? [] : hits;
          $$('.dk-sugg', sugg).forEach(function (n) { n.remove(); });
          /* Title matches are already in the site's own suggestion list, and a title
             match means the article text is not searched at all. */
          if (!hits.length || res.tier === 'title') return;
          var groups = [], index = {};
          hits.forEach(function (h) {
            if (!index[h.t]) { index[h.t] = { title: h.title, slug: h.slug, hits: [] }; groups.push(index[h.t]); }
            if (index[h.t].hits.length < 2) index[h.t].hits.push(h);
          });
          var html = '<li class="dk-sugg dk-sh" role="presentation">Found in the article text</li>';
          groups.slice(0, 4).forEach(function (g) {
            g.hits.forEach(function (h) {
              html += '<li class="dk-sugg" role="option"><a href="' + topicUrl(g.slug, h.sec) + '">' +
                esc(g.title) + ' <small class="dk-sec">\u00b7 ' + esc(h.sectionTitle) + '</small></a></li>';
            });
          });
          html += '<li class="dk-sugg" role="option"><a href="#" data-dkall="1" class="dk-all">See all ' + hits.length + ' matches</a></li>';
          sugg.insertAdjacentHTML('beforeend', html);
          sugg.hidden = false;
          q.setAttribute('aria-expanded', 'true');
        }).catch(function () {});
      }, 220);
    });
    sugg.addEventListener('click', function (e) {
      var all = e.target.closest('[data-dkall]');
      if (all) { e.preventDefault(); e.stopPropagation(); openSearch(q.value); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.target !== q || e.key !== 'Enter') return;
      if (!last.length) return;
      if (sugg.querySelector('li:not(.dk-sugg) a')) return;
      e.preventDefault();
      e.stopPropagation();
      openSearch(q.value);
    }, true);
  }

  /* ---------- print / PDF ---------- */
  function preparePrint() {
    var html = document.documentElement;
    var reopened = [];
    $$('.sec').forEach(function (s) {
      if (!s.classList.contains('open')) {
        s.classList.add('open');
        var b = s.querySelector('h2 .tg');
        if (b) b.setAttribute('aria-expanded', 'true');
        reopened.push(s);
      }
    });
    var tt = $('#tt');
    var title = (tt && tt.textContent.trim()) || document.title;
    var cat = $('#crumb') ? $('#crumb').textContent.replace(/\s+/g, ' ').trim() : '';
    var head = document.createElement('div');
    head.className = 'dk-printhead';
    head.innerHTML = '<div class="t">' + esc(title) + '</div><div class="m">' +
      (cat ? esc(cat) + ' \u00b7 ' : '') + esc(location.origin + location.pathname) + ' \u00b7 ' +
      new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) + '</div>';
    var host = document.querySelector('main') || document.body;
    host.insertBefore(head, host.firstChild);
    html.classList.add('dk-printprep');
    window.dispatchEvent(new Event('resize'));
    var cleaned = false;
    function clean() {
      if (cleaned) return;
      cleaned = true;
      html.classList.remove('dk-printprep');
      head.remove();
      reopened.forEach(function (s) {
        s.classList.remove('open');
        var b = s.querySelector('h2 .tg');
        if (b) b.setAttribute('aria-expanded', 'false');
      });
      window.removeEventListener('afterprint', clean);
    }
    window.addEventListener('afterprint', clean);
    return clean;
  }

  function doPrint() {
    var clean = preparePrint();
    setTimeout(function () {
      window.print();
      setTimeout(clean, 1200);
    }, 420);
  }

  /* ---------- Anki export of this topic's flashcards ---------- */
  function ankiText(cards, slug) {
    var tag = 'DrIslam::' + String(slug).replace(/-/g, '_');
    var lines = ['#separator:tab', '#html:true', '#tags column:3', '#notetype:Basic', '#deck:DrIslam'];
    cards.forEach(function (c) {
      var front = (c.front ? '<small>' + esc(c.front) + '</small><br>' : '') + '<b>' + esc(c.sub) + '</b>';
      var back = c.backHtml || esc(c.backText);
      lines.push(front.replace(/\t/g, ' ') + '\t' + back.replace(/\t/g, ' ') + '\t' + tag);
    });
    return lines.join('\n') + '\n';
  }
  function download(name, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function exportAnki() {
    if (!SLUG) { toast('Open a topic first: flashcards belong to one article.'); return; }
    toast('Building the Anki file\u2026', 1400);
    (window.__topic || Promise.reject(new Error('no topic'))).then(function (d) {
      var cards = cardsFor(d);
      if (!cards.length) { toast('This article has no tables or rapid-review rows to turn into cards.'); return; }
      download('dr-islam-' + SLUG + '-anki.txt', ankiText(cards, SLUG), 'text/tab-separated-values');
      toast('Exported ' + cards.length + ' cards. In Anki: File \u2192 Import, pick the file, keep the tab separator.');
    }).catch(function () { toast('Could not read this article\u2019s data.'); });
  }

  /* ---------- progress save / restore ---------- */
  function progressKeys() {
    var out = {};
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k === 'dk-prefs' || k.indexOf('dk:') === 0 || k.indexOf('dki:') === 0) out[k] = localStorage.getItem(k);
    }
    return out;
  }
  function exportProgress() {
    var keys = progressKeys();
    var payload = {
      app: 'DrIslam library progress', version: 1,
      exportedAt: new Date().toISOString(), site: location.origin + ROOT, keys: keys
    };
    download('dr-islam-progress-' + new Date().toISOString().slice(0, 10) + '.json',
      JSON.stringify(payload, null, 1), 'application/json');
    toast('Saved ' + Object.keys(keys).length + ' entries: prefs, notes, bookmarks, scores and review state.', 4200);
  }
  function importProgress(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(String(reader.result)); } catch (e) { toast('That file is not valid JSON.'); return; }
      if (!data || !data.keys || typeof data.keys !== 'object') { toast('That does not look like a DrIslam progress file.'); return; }
      var keys = data.keys, names = Object.keys(keys);
      if (!names.length) { toast('The file has no progress in it.'); return; }
      var when = data.exportedAt ? new Date(data.exportedAt).toLocaleString() : 'an unknown date';
      if (!confirm('Restore ' + names.length + ' entries from ' + when + '?\n\nThis replaces what is saved in this browser now. Save your current progress first if you want to keep it.')) return;
      var ok = 0;
      names.forEach(function (k) { try { localStorage.setItem(k, keys[k]); ok++; } catch (e) {} });
      toast('Restored ' + ok + ' entries. Reloading\u2026', 1600);
      setTimeout(function () { location.reload(); }, 1200);
    };
    reader.readAsText(file);
  }
  function pickFile(accept, cb) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      if (input.files && input.files[0]) cb(input.files[0]);
      input.remove();
    });
    input.click();
  }

  /* ---------- offline cache + install ---------- */
  function offlinePanel() {
    var d = document.createElement('div');
    d.className = 'dkdlg';
    d.innerHTML =
      '<div class="dk-panel" role="dialog" aria-modal="true" aria-label="Offline and install">' +
        '<div class="dk-phead"><h2>Offline &amp; install</h2><button class="dk-x" type="button" aria-label="Close">&times;</button></div>' +
        '<div class="dk-pbody">' +
          '<div class="dk-row"><div class="dk-grow"><b>Offline engine</b><small id="dk-sw">checking\u2026</small></div></div>' +
          '<div class="dk-row"><div class="dk-grow"><b>Cached on this device</b><small id="dk-size">checking\u2026</small></div>' +
            '<button class="dk-btn" id="dk-clear" type="button">Clear cache</button></div>' +
          '<div class="dk-row"><div class="dk-grow"><b>Install to the home screen</b><small>' +
            'Chrome on Android: menu \u2192 "Add to Home screen" or "Install app". iPhone Safari: Share \u2192 "Add to Home Screen". ' +
            'Installed, the library opens without browser chrome and the pages you have read stay available offline.</small></div></div>' +
          '<div class="dk-row"><div class="dk-grow"><b>How offline works</b><small>Pages, article data and photos are kept as you read them, ' +
            'not all at once (the library is about 530 MB). A topic you have opened opens again with no connection.</small></div></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(d);
    function close() { d.remove(); }
    d.addEventListener('click', function (e) { if (e.target === d) close(); });
    $('.dk-x', d).addEventListener('click', close);

    var swEl = $('#dk-sw', d);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration(ROOT).then(function (reg) {
        if (!reg) { swEl.textContent = 'Not registered yet. Reload once on a secure (https) page.'; return; }
        var w = reg.active || reg.waiting || reg.installing;
        swEl.textContent = (reg.active ? 'Active' : 'Starting') + (reg.scope ? ' \u00b7 ' + reg.scope : '');
        if (!w) swEl.textContent += ' (installing\u2026)';
      }).catch(function () { swEl.textContent = 'Could not read the offline engine state.'; });
    } else swEl.textContent = 'This browser does not support service workers.';

    function size() {
      var el = $('#dk-size', d);
      if (!navigator.storage || !navigator.storage.estimate) { el.textContent = 'This browser does not report storage use.'; return; }
      navigator.storage.estimate().then(function (e) {
        var mb = function (n) { return (n / 1048576).toFixed(1) + ' MB'; };
        el.textContent = mb(e.usage || 0) + ' used' + (e.quota ? ' of ' + mb(e.quota) + ' available' : '');
      });
    }
    size();

    $('#dk-clear', d).addEventListener('click', function () {
      if (!confirm('Clear the pages saved for offline reading?\n\nYour notes, bookmarks, scores and review state are not touched.')) return;
      var btn = this;
      btn.disabled = true;
      var done = function () { toast('Offline cache cleared. Pages are saved again as you open them.', 4000); setTimeout(size, 700); btn.disabled = false; };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'clear' });
        setTimeout(done, 400);
      } else if (window.caches) {
        caches.keys().then(function (names) {
          return Promise.all(names.map(function (n) { return caches.delete(n); }));
        }).then(done).catch(function () { btn.disabled = false; });
      } else { btn.disabled = false; }
    });
  }

  /* ---------- toolbar ---------- */
  var ICON = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v11"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="7" rx="2"/><path d="M7 16h10v5H7z"/></svg>',
    anki: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v12M8 11l4 4 4-4"/><path d="M4 19h16"/></svg>',
    save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M8 3v6h7M8 15h8"/></svg>',
    restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    offline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12.5a10 10 0 0 1 14 0M8 16a6 6 0 0 1 8 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor" stroke="none"/></svg>'
  };

  function initToolbar() {
    var fab = document.createElement('button');
    fab.id = 'dkfab';
    fab.type = 'button';
    fab.setAttribute('aria-label', 'DrIslam tools');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';
    document.body.appendChild(fab);

    var menu = document.createElement('div');
    menu.id = 'dkmenu';
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    var items = [
      { id: 'search', icon: ICON.search, label: 'Search every article', sub: 'Titles first, then the text of every article', run: function () { openSearch(''); } },
      { id: 'review', icon: ICON.cards, label: 'Review queue', sub: 'Flashcards from every topic you have studied', run: function () { location.href = BASE + 'review.html'; } },
      { sep: 1 },
      { id: 'print', icon: ICON.print, label: 'Print / save as PDF', sub: 'Tables and flowcharts laid out for paper', run: doPrint },
      { id: 'anki', icon: ICON.anki, label: 'Export flashcards to Anki', sub: SLUG ? 'This article\u2019s cards as an importable file' : 'Open a topic first', run: exportAnki },
      { sep: 1 },
      { id: 'save', icon: ICON.save, label: 'Save progress to a file', sub: 'Prefs, notes, bookmarks, scores, review state', run: exportProgress },
      { id: 'restore', icon: ICON.restore, label: 'Restore progress from a file', sub: 'Bring it back on this or another device', run: function () { pickFile('.json,application/json', importProgress); } },
      { id: 'offline', icon: ICON.offline, label: 'Offline & install', sub: 'Cache, storage used, add to home screen', run: offlinePanel }
    ];
    var html = '<div class="dk-h">DrIslam</div>';
    items.forEach(function (it) {
      if (it.sep) { html += '<div class="dk-sep"></div>'; return; }
      html += '<button type="button" role="menuitem" data-dk="' + it.id + '">' + it.icon + '<span>' + esc(it.label) +
        (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</span></button>';
    });
    menu.innerHTML = html;
    document.body.appendChild(menu);

    function closeMenu() { menu.hidden = true; fab.setAttribute('aria-expanded', 'false'); }
    fab.addEventListener('click', function () {
      var open = menu.hidden;
      menu.hidden = !open;
      fab.setAttribute('aria-expanded', String(open));
    });
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('[data-dk]');
      if (!b) return;
      closeMenu();
      var it = items.filter(function (x) { return x.id === b.dataset.dk; })[0];
      if (it && it.run) it.run();
    });
    document.addEventListener('click', function (e) {
      if (!menu.hidden && !e.target.closest('#dkmenu') && !e.target.closest('#dkfab')) closeMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menu.hidden) closeMenu();
      var t = e.target || {};
      var typing = /INPUT|TEXTAREA|SELECT/.test(t.tagName || '') || t.isContentEditable;
      if (!typing && (e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openSearch(''); }
    });
  }

  /* ---------- deep links: open the section a search hit pointed at ---------- */
  function focusHash() {
    var m = (location.hash || '').match(/^#s-(.+)$/);
    if (!m) return;
    var id = decodeURIComponent(m[1]);
    var sec = document.getElementById('s-' + id);
    if (!sec) return;
    if (!sec.classList.contains('open')) {
      sec.classList.add('open');
      var b = sec.querySelector('h2 .tg');
      if (b) b.setAttribute('aria-expanded', 'true');
    }
    sec.classList.add('dk-flash');
    setTimeout(function () { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
    setTimeout(function () { sec.classList.remove('dk-flash'); }, 2200);
  }

  /* ---------- service worker ---------- */
  function initPWA() {
    var html = document.documentElement;
    if (!('serviceWorker' in navigator)) { html.dataset.dkSw = 'unsupported'; return; }
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      html.dataset.dkSw = 'insecure'; return;
    }
    navigator.serviceWorker.register(ROOT + 'sw.js', { scope: ROOT }).then(function () {
      html.dataset.dkSw = 'registered';
      navigator.serviceWorker.ready.then(function () { html.dataset.dkSw = 'ready'; });
    }).catch(function (e) { html.dataset.dkSw = 'error'; html.dataset.dkSwMsg = e.message; });
  }

  /* ---------- boot ---------- */
  function boot() {
    initToolbar();
    /* A print started from the browser's own menu gets the same paper geometry
       and the same title block as the overlay's Print item. */
    window.addEventListener('beforeprint', function () {
      if (!document.documentElement.classList.contains('dk-printprep')) preparePrint();
    });
    wireHomeSearch();
    focusHash();
    initPWA();
    if (SLUG) { LS.set('dki:seen:' + SLUG, Date.now()); }
    var q = new URLSearchParams(location.search).get('dkq');
    if (q) openSearch(q);
  }

  window.DK = {
    BASE: BASE, ROOT: ROOT, DATA: DATA, esc: esc, plain: plain, inline: inline,
    cardsFor: cardsFor, toast: toast, openSearch: openSearch, doPrint: doPrint, preparePrint: preparePrint,
    exportAnki: exportAnki, exportProgress: exportProgress, importProgress: importProgress,
    ankiText: ankiText, download: download, LS: LS, SLUG: SLUG, Search: Search
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
