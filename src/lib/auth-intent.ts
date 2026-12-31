export interface PendingAuthIntent {
  mode: 'login' | 'signup' | 'google-login' | 'google-signup';
  roomId: string;
  role?: 'admin' | 'user';
  displayName?: string;
  createdAt: number;
}

const STORAGE_KEY = 'study_eco_pending_auth_intent';
const GOOGLE_ROOM_PROMPT_KEY = 'study_eco_google_room_prompt';
const MAX_AGE_MS = 2 * 60 * 1000; // 2 minutes safety TTL

export function sanitizeRoomId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export function setPendingAuthIntent(intent: Omit<PendingAuthIntent, 'createdAt'>): void {
  try {
    const payload: PendingAuthIntent = {
      ...intent,
      roomId: sanitizeRoomId(intent.roomId || ''),
      createdAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    // Also clean up any legacy keys that previously caused users to get stuck on 'global'
    localStorage.removeItem('targetRoomId');
    localStorage.removeItem('targetRole');
    localStorage.removeItem('targetDisplayName');
    localStorage.removeItem('isRegistering');
  } catch (err) {
    console.warn('[AuthIntent] Failed to store pending auth intent:', err);
  }
}

export function getPendingAuthIntent(): PendingAuthIntent | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingAuthIntent;
    if (!parsed || typeof parsed !== 'object') {
      clearPendingAuthIntent();
      return null;
    }
    if (Date.now() - (parsed.createdAt || 0) > MAX_AGE_MS) {
      clearPendingAuthIntent();
      return null;
    }
    return {
      ...parsed,
      roomId: sanitizeRoomId(parsed.roomId || ''),
    };
  } catch {
    clearPendingAuthIntent();
    return null;
  }
}

export function clearPendingAuthIntent(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('targetRoomId');
    localStorage.removeItem('targetRole');
    localStorage.removeItem('targetDisplayName');
    localStorage.removeItem('isRegistering');
  } catch {
    // ignore storage errors
  }
}

export function setGoogleRoomPromptRequired(required: boolean): void {
  try {
    if (required) {
      sessionStorage.setItem(GOOGLE_ROOM_PROMPT_KEY, '1');
    } else {
      sessionStorage.removeItem(GOOGLE_ROOM_PROMPT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isGoogleRoomPromptRequired(): boolean {
  try {
    return sessionStorage.getItem(GOOGLE_ROOM_PROMPT_KEY) === '1';
  } catch {
    return false;
  }
}
