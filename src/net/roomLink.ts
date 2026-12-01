const PARAM = 'room';

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function roomCodeFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const code = new URLSearchParams(window.location.search).get(PARAM);
    const clean = code ? normalizeRoomCode(code) : '';
    return clean.length >= 3 ? clean : null;
  } catch {
    return null;
  }
}

export function setRoomCodeInUrl(code: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    const url = new URL(window.location.href);
    if (code) url.searchParams.set(PARAM, code);
    else url.searchParams.delete(PARAM);
    const href = url.toString().replace(/([?&]fresh)=(?=&|$)/, '$1');
    if (href !== window.location.href) window.history.replaceState(window.history.state, '', href);
  } catch {
    /* ignore */
  }
}

export function roomLink(code: string): string {
  if (typeof window === 'undefined') return code;
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set(PARAM, code);
  return url.toString();
}
