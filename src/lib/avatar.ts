// AUTH-003: people without a photo get an initials badge, never a stock photo of a stranger.
// Returned as an SVG data URL so it works in any <img> (no network request, allowed by the CSP img-src data:).
export function initialsOf(name: string | undefined | null): string {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}

export function initialsAvatar(name: string | undefined | null): string {
  const text = initialsOf(name).replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F59E0B"/><stop offset="1" stop-color="#B45309"/></linearGradient></defs>`
    + `<rect width="300" height="300" fill="url(#g)"/>`
    + `<text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="120" font-weight="700" fill="#0F172A">${text}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
