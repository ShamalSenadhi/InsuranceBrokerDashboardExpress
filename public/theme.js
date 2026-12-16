// Runs before first paint (no flash of wrong theme). Kept external because the CSP forbids inline scripts.
(function () {
  try {
    var t = localStorage.getItem('theme');
    if (!t) t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
  } catch (e) { document.documentElement.setAttribute('data-theme', 'light'); }
})();
