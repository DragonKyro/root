const UUID_KEY = 'root.uuid';
const NAME_KEY = 'root.displayName';

export function freshTabMode(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const q = new URLSearchParams(window.location.search);
    return q.has('fresh');
  } catch {
    return false;
  }
}

export function getOrCreateUuid(): string {
  const fresh = freshTabMode();
  try {
    const storage = fresh ? sessionStorage : localStorage;
    const existing = storage.getItem(UUID_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : fallbackUuid();
    storage.setItem(UUID_KEY, next);
    return next;
  } catch {
    return fallbackUuid();
  }
}

export function regenerateUuid(): string {
  const fresh =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : fallbackUuid();
  try {
    const storage = freshTabMode() ? sessionStorage : localStorage;
    storage.setItem(UUID_KEY, fresh);
  } catch {
    /* ignore */
  }
  return fresh;
}

export function getSavedDisplayName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveDisplayName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* ignore */
  }
}

function fallbackUuid(): string {
  const rand = () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  return `${rand()}-${rand()}-${rand()}-${rand()}`;
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}
