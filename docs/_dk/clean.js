/* Remove the controls that only exist to post to the site's backend.
   clean.css hides them before the first paint; this takes them out of the DOM
   so nothing can focus them, and keeps the search suggestion list clean when it
   is rebuilt on every keystroke. */
(function () {
  var SEL = ['#dkchat', '#dkfb', '#reviews', '#revd', '#reqbtn', '#reqpop', '#appp',
             '[data-panel="appp"]', '[data-open="appp"]', '.addt'];
  var LATE = ['.srate', '.rtot', '.rc', '.srs', '.srf', '.ssug', '.sdlg'];
  function drop(sel) {
    var n = document.querySelectorAll(sel);
    for (var i = 0; i < n.length; i++) if (n[i].parentNode) n[i].parentNode.removeChild(n[i]);
  }
  function clean() {
    SEL.concat(LATE).forEach(drop);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', clean);
  else clean();
  // the suggestion list and the article side panel are rebuilt as you use them
  var pending = false;
  new MutationObserver(function () {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; clean(); }, 120);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
