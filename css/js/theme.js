/* theme.js — mode TERANG / GELAP dan ukuran teks. Dimuat di <head> semua halaman agar langsung terpasang (tanpa kedip).
   Tema disimpan di browser (localStorage 'qc_theme'); atribut <html data-theme="light|dark">.
   Ukuran teks disimpan di 'qc_zoom' (1 / 1.1 / 1.25) dan dipasang sebagai zoom halaman. */
(function () {
  'use strict';
  var KEY = 'qc_theme', ZKEY = 'qc_zoom', root = document.documentElement;
  function get() { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; } }
  function label(t) { return t === 'dark' ? '☀ Terang' : '🌙 Gelap'; }
  function apply(t) {
    root.setAttribute('data-theme', t);
    document.querySelectorAll('[data-qc-theme]').forEach(function (b) { b.textContent = label(t); });
  }
  function setTheme(t) {
    try { localStorage.setItem(KEY, t); } catch (e) { /* abaikan */ }
    apply(t);
    window.dispatchEvent(new CustomEvent('qc-theme', { detail: t }));
  }
  function getZoom() { try { var z = parseFloat(localStorage.getItem(ZKEY)); return z === 1.1 || z === 1.25 ? z : 1; } catch (e) { return 1; } }
  function setZoom(z) {
    try { localStorage.setItem(ZKEY, String(z)); } catch (e) { /* abaikan */ }
    root.style.zoom = z === 1 ? '' : String(z);
    window.dispatchEvent(new Event('resize'));
  }
  apply(get());
  if (getZoom() !== 1) root.style.zoom = String(getZoom());
  window.QCTheme = {
    get: get, set: setTheme,
    toggle: function () { setTheme(get() === 'dark' ? 'light' : 'dark'); },
    getZoom: getZoom, setZoom: setZoom,
    btnHTML: function () { return '<button type="button" class="btn" data-qc-theme title="Ganti mode gelap / terang">' + label(get()) + '</button>'; }
  };
  document.addEventListener('click', function (e) { if (e.target.closest('[data-qc-theme]')) window.QCTheme.toggle(); });
})();
