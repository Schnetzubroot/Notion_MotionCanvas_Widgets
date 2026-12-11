// Version of the Werkzeugkasten, shown in a small footer on every tool page.
// Bump VERSION (date + running number of the day) and CHANGE with every change to werkzeuge/ or lib/.
(function () {
  const VERSION = '2026.12.11-2';
  const CHANGE = '3D-Plotter: Option ebene (R²) / raum (R³)';
  window.MW_VERSION = VERSION;
  const src = document.currentScript && document.currentScript.src;
  function show() {
    const f = document.createElement('div');
    f.className = 'mw-version';
    f.style.cssText = 'margin:24px auto 12px;text-align:center;font-size:11px;opacity:.55;font-family:inherit';
    f.textContent = 'Werkzeugkasten · Version ' + VERSION + ' · ' + CHANGE;
    f.title = 'Stimmt diese Version nicht mit der neuesten überein, die Seite neu laden (in Notion: Embed neu laden).';
    document.body.appendChild(f);
    // compare with the version on the server (bypassing the cache): tells when an old copy is loaded
    if (!src || !window.fetch) return;
    fetch(src.split('?')[0] + '?nocache=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(t => {
      const m = t.match(/VERSION = '([^']+)'/); if (!m || m[1] === VERSION) return;
      const a = document.createElement('a'); a.href = '#'; a.textContent = ' · neuere Version ' + m[1] + ' verfügbar, neu laden';
      a.onclick = e => { e.preventDefault(); location.reload(); }; f.style.opacity = '1'; f.appendChild(a);
    }).catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
