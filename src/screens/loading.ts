// The waiting screen (#boot in index.html: the main menu's background, the title, "CARICAMENTO…"):
// at start until the first screen is ready, and again whenever a screen takes long to build (a race on
// the Pi takes about a minute). Plain HTML, so it shows at once, before any art is loaded.

/** Shows or hides the waiting screen (nothing outside a browser, as in the tests). */
export function showLoading(on: boolean): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('boot');
  if (el) el.style.display = on ? 'flex' : 'none';
}

let fillTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The offline copy fills in the background (tools/vite-plugin-offline.ts, D345) only while no screen is being
 * built: paused at once when one starts, resumed a few seconds after it is shown (a phone over 4G gives its
 * bandwidth to the race first). Nothing without a service worker (development, tests).
 */
export function offlineFill(on: boolean): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  clearTimeout(fillTimer);
  const send = () => void navigator.serviceWorker.getRegistration().then((r) => r?.active?.postMessage(on ? 'fill' : 'pause')).catch(() => {});
  if (on) fillTimer = setTimeout(send, 3000);
  else send();
}
