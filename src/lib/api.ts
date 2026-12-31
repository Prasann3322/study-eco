import { auth } from './firebase';
import { Capacitor } from '@capacitor/core';

// Resolve API URL for web and APK
export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/')
    ? path
    : `/${path}`;

  if (!Capacitor.isNativePlatform()) {
    return normalizedPath;
  }

  const baseUrl = import.meta.env.VITE_API_BASE_URL
    ?.trim()
    .replace(/\/+$/, '');

  if (!baseUrl || !baseUrl.startsWith('https://')) {
    throw new Error('Native API server URL is not configured.');
  }

  return `${baseUrl}${normalizedPath}`;
}

// Fetch with timeout
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 35000
): Promise<Response> {
  const headers = new Headers(init.headers);

if (url.startsWith(getApiUrl('/api/'))) {
  const token = await auth.currentUser?.getIdToken();

  if (!token) {
    throw new Error('Please log in to continue.');
  }

  headers.set('Authorization', `Bearer ${token}`);
}
  const hasAbortController = typeof AbortController !== 'undefined';
  const controller = hasAbortController ? new AbortController() : null;

  const timeoutId = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    return await fetch(url, {
  ...init,
  headers,
  ...(controller ? { signal: controller.signal } : {}),
});
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        'Request timed out. Please check your connection and try again.'
      );
    }
    throw err;
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

// Safely parse JSON response
export async function safeReadJson<T = any>(
  response: Response
): Promise<T | null> {
  try {
    const text = await response.text();
    if (!text || !text.trim()) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}