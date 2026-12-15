// Aplica o tema escolhido (claro, escuro ou automático) antes da página aparecer.
(function () {
  var KEY = 'painel-tema';
  var COLORS = { light: '#fbf6f1', dark: '#170807' };
  function get() {
    try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; }
  }
  function apply(mode) {
    var root = document.documentElement;
    if (mode === 'light' || mode === 'dark') root.setAttribute('data-theme', mode);
    else root.removeAttribute('data-theme');
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      var m = metas[i];
      var def = m.getAttribute('data-default') || m.getAttribute('content');
      m.setAttribute('data-default', def);
      m.setAttribute('content', mode === 'light' || mode === 'dark' ? COLORS[mode] : def);
    }
  }
  function set(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) {}
    apply(mode);
  }
  window.Tema = { get: get, set: set, apply: apply };
  apply(get());
})();
