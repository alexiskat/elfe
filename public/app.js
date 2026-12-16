// elfe: progressive enhancement only. The page works without this file.
(() => {
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');
  const btn = document.querySelector('.theme-toggle');
  if (!btn) return;
  const sync = () => {
    const light = root.dataset.theme === 'light';
    btn.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    if (meta) meta.content = light ? '#F0F9FF' : '#0B1220';
  };
  btn.hidden = false;
  sync();
  btn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('elfe.theme', root.dataset.theme); } catch {}
    sync();
  });
})();
