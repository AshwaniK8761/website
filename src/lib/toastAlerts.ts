/**
 * Non-blocking replacement for window.alert().
 *
 * The portals call alert() in ~77 places (booking results, wallet errors, KYC actions…). A native
 * alert freezes the whole page, including timers and live updates, until OK is clicked, and looks
 * like a browser error. Every alert() now shows a dismissible toast instead: errors are announced
 * by screen readers at once (role="alert"), other messages politely (role="status"). Esc or × closes
 * the newest one; each also closes itself after a few seconds (longer messages stay longer).
 * window.confirm() is left alone: those calls need an answer before the code continues.
 */
const ERROR_RE = /❌|⚠|error|failed|could not|couldn't|insufficient|denied|invalid|not allowed|unable/i;

export function installToastAlerts(): void {
  if (typeof window === 'undefined' || (window as any).__toastAlerts) return;
  (window as any).__toastAlerts = true;

  const region = document.createElement('div');
  region.setAttribute('aria-label', 'Messages');
  region.style.cssText = 'position:fixed;z-index:2147483000;top:16px;right:16px;left:16px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none';
  document.body.appendChild(region);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && region.lastElementChild) region.lastElementChild.remove(); });

  window.alert = (message?: unknown) => {
    const text = String(message ?? '').trim();
    if (!text) return;
    const isError = ERROR_RE.test(text);
    const el = document.createElement('div');
    el.setAttribute('role', isError ? 'alert' : 'status');
    el.style.cssText = `pointer-events:auto;max-width:min(440px,100%);padding:12px 44px 12px 14px;border-radius:12px;font:500 13px/1.5 Inter,system-ui,sans-serif;white-space:pre-line;overflow-wrap:anywhere;position:relative;box-shadow:0 10px 30px rgba(0,0,0,.35);color:#F8FAFC;background:${isError ? '#7F1D1D' : '#0F172A'};border:1px solid ${isError ? '#F87171' : '#475569'}`;
    el.textContent = text;
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss message');
    close.textContent = '×';
    close.style.cssText = 'position:absolute;top:6px;right:6px;width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:inherit;font-size:20px;line-height:1;cursor:pointer';
    close.onclick = () => el.remove();
    el.appendChild(close);
    region.appendChild(el);
    while (region.children.length > 4) region.firstElementChild?.remove();
    window.setTimeout(() => el.remove(), Math.min(15000, 5000 + text.length * 40));
  };
}
