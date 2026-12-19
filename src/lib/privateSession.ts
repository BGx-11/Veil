import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { toast } from 'sonner';

let session: string | undefined;
let registration: Promise<void> | undefined;

export function inPrivateWindow() {
  if (typeof window === 'undefined') return false;
  if (isTauri()) return getCurrentWindow().label.startsWith('incognito-');
  return new URLSearchParams(window.location.search).get('incognito') === 'true';
}

export async function openPrivateWindow() {
  if (!isTauri()) {
    toast.info('Open Veil for Windows to use private windows. This page is a preview.');
    return;
  }
  try {
    await invoke('open_incognito_window');
  } catch (error) {
    toast.warning(typeof error === 'string' ? error : 'Could not open a private window.');
  }
}

// Initialize before any private page, icon or search request can be sent.
export function preparePrivateSession() {
  if (!isTauri() || !inPrivateWindow()) return Promise.resolve();
  session ??= crypto.randomUUID();
  registration ??= invoke<void>('register_private_session', { session }).catch(error => {
    registration = undefined;
    throw error;
  });
  return registration;
}

export function privateProxyQuery(isPrivate: boolean): string {
  if (!isPrivate || typeof window === 'undefined') return '';
  return '&incognito=true&session=' + encodeURIComponent(session ?? '');
}
