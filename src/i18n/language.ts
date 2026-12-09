import { useSyncExternalStore } from 'react';

export type Language = 'en' | 'zh-CN';
const storageKey = 'plasmidpop.language';
let fallback: Language = 'en';
let storageWritable = true;
const listeners = new Set<() => void>();

export function isLanguage(value: string | null): value is Language {
  return value === 'en' || value === 'zh-CN';
}

function readLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  try {
    const value = window.localStorage.getItem(storageKey);
    return isLanguage(value) ? value : 'en';
  } catch {
    return fallback;
  }
}

let currentLanguage = readLanguage();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Language {
  if (storageWritable) currentLanguage = readLanguage();
  return currentLanguage;
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getSnapshot, () => 'en');
}

export function setLanguage(language: Language): void {
  fallback = language;
  try {
    window.localStorage.setItem(storageKey, language);
    storageWritable = true;
  } catch {
    // Storage can be unavailable. Keep the selection for the current session.
    storageWritable = false;
  }
  currentLanguage = language;
  for (const listener of listeners) listener();
}

/** Bridge for imperative UI such as the sequence context menu. */
export function translate(english: string, chinese: string): string {
  return currentLanguage === 'zh-CN' ? chinese : english;
}
