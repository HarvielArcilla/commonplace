/* The documentation site: search, copying code, the list of pages on small screens. */
(function () {
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  var up = document.body.getAttribute('data-up');
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  if (mac) $$('.mod').forEach(function (m) { m.textContent = '⌘'; });

  // The pages beside this one: closed on small screens.
  var side = document.querySelector('.side');
  if (side) {
    var small = window.matchMedia('(max-width: 900px)');
    var fit = function () { side.open = !small.matches; };
    fit(); small.addEventListener('change', fit);
    var here = side.querySelector('[aria-current]');
    if (here && !small.matches) side.scrollTop = here.getBoundingClientRect().top - side.getBoundingClientRect().top - side.clientHeight / 2;
  }

  // Films: a button over each until it's played. One plays at a time.
  $$('.film video').forEach(function (v, i, all) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'play';
    b.setAttribute('aria-label', 'Play: ' + v.getAttribute('aria-label'));
    b.innerHTML = '<span><svg viewBox="0 0 14 16" fill="currentColor" aria-hidden="true"><path d="M1 1.300v13.400a.7.7 0 0 0 1.060.6l11.200-6.700a.7.7 0 0 0 0-1.200L2.060.7A.7.7 0 0 0 1 1.300z"/></svg>Watch <small>1 min</small></span>';
    v.controls = false;
    b.addEventListener('click', function () { v.play(); v.focus(); });
    v.addEventListener('play', function () { b.remove(); v.controls = true; all.forEach(function (x) { if (x !== v) x.pause(); }); });
    v.addEventListener('ended', function () { v.controls = false; v.load(); v.parentNode.appendChild(b); });
    v.parentNode.appendChild(b);
  });

  $$('.copy').forEach(function (b) {
    b.addEventListener('click', function () {
      navigator.clipboard.writeText(b.parentNode.querySelector('pre').textContent).then(function () {
        b.textContent = 'Copied';
        setTimeout(function () { b.textContent = 'Copy'; }, 1500);
      });
    });
  });

  // On this page: the part being read.
  var toc = document.querySelector('.toc');
  if (toc) {
    var links = $$('a', toc);
    var heads = links.map(function (a) { return document.getElementById(decodeURIComponent(a.hash.slice(1))); });
    var mark = function () {
      var at = -1;
      heads.forEach(function (h, i) { if (h.getBoundingClientRect().top < 140) at = i; });
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) at = heads.length - 1;
      links.forEach(function (a, i) { if (i === at) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
      var on = links[at];
      if (on && (on.offsetTop < toc.scrollTop || on.offsetTop > toc.scrollTop + toc.clientHeight - 40)) toc.scrollTop = on.offsetTop - 80;
    };
    var due = false;
    addEventListener('scroll', function () { if (!due) { due = true; requestAnimationFrame(function () { due = false; mark(); }); } }, { passive: true });
    mark();
  }

  // Search. Its index comes the first time it's opened.
  var box = document.querySelector('.search'), input = box.querySelector('input'), hits = box.querySelector('.hits');
  var index = null, on = 0;
  var load = function () {
    if (index) return;
    var s = document.createElement('script');
    s.src = up + 'search.js';
    s.onload = function () { index = window.commonplaceIndex.map(function (x) { return { path: x[0], page: x[1], at: x[2], head: x[3], text: x[4], low: [x[1], x[3], x[4]].map(function (t) { return t.toLowerCase(); }) }; }); draw(); };
    document.head.appendChild(s);
  };
  // Every word has to be somewhere: in the page's name best, then its heading, then the text.
  var score = function (x, words, all) {
    var total = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], page = x.low[0].indexOf(w), head = x.low[1].indexOf(w), text = x.low[2].indexOf(w);
      if (page < 0 && head < 0 && text < 0) return 0;
      if (page > -1) total += x.at ? 3 : 16;
      if (head > -1) total += head === 0 || /\W/.test(x.low[1][head - 1]) ? 12 : 1;
      if (text > -1) total += text === 0 || /\W/.test(x.low[2][text - 1]) ? 3 : 1;
    }
    if (!x.at && x.low[0] === all) total += 50; else if (x.low[1] === all) total += 30;
    if (words.length > 1 && (x.low[1] + ' ' + x.low[2]).indexOf(all) > -1) total += 8;
    return total;
  };
  var marked = function (text, words) {
    var out = document.createDocumentFragment();
    var re = new RegExp('(' + words.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig');
    text.split(re).forEach(function (t, i) { if (i % 2) { var m = document.createElement('mark'); m.textContent = t; out.appendChild(m); } else out.appendChild(document.createTextNode(t)); });
    return out;
  };
  var draw = function () {
    var all = input.value.trim().toLowerCase(), words = all.split(/\s+/).filter(Boolean);
    hits.textContent = '';
    on = 0;
    if (!index || !words.length) return;
    var found = index.map(function (x) { return { x: x, n: score(x, words, all) }; }).filter(function (f) { return f.n; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
    if (!found.length) { var none = document.createElement('p'); none.textContent = 'No results for “' + input.value.trim() + '”.'; hits.appendChild(none); return; }
    found.forEach(function (f) {
      var x = f.x, a = document.createElement('a'), b = document.createElement('b'), page = document.createElement('small'), text = document.createElement('span');
      a.href = up + x.path + '.html' + (x.at ? '#' + x.at : '');
      a.setAttribute('role', 'option');
      b.appendChild(marked(x.head || x.page, words));
      if (x.head) { page.textContent = x.page; }
      var at = Math.max(0, words.reduce(function (n, w) { var i = x.low[2].indexOf(w); return i > -1 && (n < 0 || i < n) ? i : n; }, -1) - 40);
      if (at) at = x.text.indexOf(' ', at) + 1;
      text.appendChild(marked((at ? '… ' : '') + x.text.slice(at, at + 150), words));
      a.appendChild(b); a.appendChild(page); a.appendChild(text);
      a.addEventListener('click', function () { box.close(); });
      hits.appendChild(a);
    });
    point(0);
  };
  var point = function (to) {
    var list = $$('a', hits);
    if (!list.length) return;
    on = (to + list.length) % list.length;
    list.forEach(function (a, i) { a.setAttribute('aria-selected', i === on); });
    list[on].scrollIntoView({ block: 'nearest' });
  };
  var open = function () { load(); if (!box.open) box.showModal(); input.focus(); input.select(); };
  document.querySelector('.ask').addEventListener('click', open);
  input.addEventListener('input', draw);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); point(on + (e.key === 'ArrowDown' ? 1 : -1)); }
    if (e.key === 'Enter') { var a = $$('a', hits)[on]; if (a) { e.preventDefault(); a.click(); } }
  });
  box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
  document.addEventListener('keydown', function (e) {
    var typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); open(); }
  });
})();
