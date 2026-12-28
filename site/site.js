/* The page list: closed on phones, "Go to…" narrows it, Ctrl+K or ⌘K focuses it. */
(function () {
  var side = document.querySelector('.side');
  if (!side) return;
  var small = window.matchMedia('(max-width: 900px)');
  var fit = function () { side.open = !small.matches; };
  fit(); small.addEventListener('change', fit);

  var here = side.querySelector('[aria-current]');
  if (here && !small.matches) side.scrollTop = here.getBoundingClientRect().top - side.getBoundingClientRect().top - side.clientHeight / 2;

  var box = side.querySelector('input'), none = side.querySelector('.none');
  var shown = function () { return Array.prototype.filter.call(side.querySelectorAll('nav a'), function (a) { return !a.parentNode.hidden; }); };
  box.addEventListener('input', function () {
    var q = box.value.trim().toLowerCase();
    side.querySelectorAll('nav section').forEach(function (s) {
      var group = s.querySelector('h2').textContent.toLowerCase().indexOf(q) > -1, any = false;
      s.querySelectorAll('li').forEach(function (li) { li.hidden = !group && li.textContent.toLowerCase().indexOf(q) < 0; if (!li.hidden) any = true; });
      s.hidden = !any;
    });
    none.hidden = shown().length > 0;
  });
  box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && box.value.trim() && shown()[0]) shown()[0].click(); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); side.open = true; box.focus(); box.select(); }
  });
})();
