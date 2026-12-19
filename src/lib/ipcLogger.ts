import { invoke, isTauri } from '@tauri-apps/api/core';
import { useBrowserStore } from './store';

/**
 * A central error-logging service wrapping Tauri `invoke` calls.
 * Catches errors, logs them to the console, and triggers UI Toasts for critical failures.
 */
export async function safeInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  try {
    if (!isTauri()) {
      console.warn(`[Tauri Mock] ${cmd} called but Tauri is not available in this environment.`);
      return null;
    }
    const result = await invoke<T>(cmd, args);
    return result;
  } catch (error) {
    console.error(`[IPC Error] Failed to invoke '${cmd}':`, error);
    
    // Provide user feedback via toast
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : `Failed to execute: ${cmd}`;
    useBrowserStore.getState().addToast(`System Error: ${message}`, 'warning');
    
    return null;
  }
}

/**
 * Invokes without waiting, used for 'fire and forget' operations
 * like closing a window where we don't care about the result.
 */
export function fireInvoke(cmd: string, args?: Record<string, unknown>): void {
  if (!isTauri()) {
    return;
  }
  invoke(cmd, args).catch((error) => {
    console.error(`[IPC Error (Fire & Forget)] Failed to invoke '${cmd}':`, error);
  });
}
