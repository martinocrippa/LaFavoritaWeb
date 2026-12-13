// The waiting screen (#boot in index.html: the main menu's background, the title, "CARICAMENTO…"):
// at start until the first screen is ready, and again whenever a screen takes long to build (a race on
// the Pi takes about a minute). Plain HTML, so it shows at once, before any art is loaded.

/** Shows or hides the waiting screen (nothing outside a browser, as in the tests). */
export function showLoading(on: boolean): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('boot');
  if (el) el.style.display = on ? 'flex' : 'none';
}
