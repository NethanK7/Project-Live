/**
 * @project-framework/mobile — iOS / Android (Capacitor) & PWA bridge.
 *
 * Automatically detects whether the app is running inside Capacitor (native iOS/Android),
 * standalone PWA, or a mobile browser, and exposes safe haptics, wake-lock, and platform info.
 */
export function platform() {
  const cap = typeof window !== 'undefined' && window.Capacitor;
  if (cap && typeof cap.getPlatform === 'function') return cap.getPlatform(); // 'ios' | 'android' | 'web'
  return 'web';
}

export function isNativeMobile() {
  const p = platform();
  return p === 'ios' || p === 'android';
}

/** Trigger subtle tactile feedback on iOS / Android (no-op on desktop browsers). */
export async function haptic(style = 'light') {
  try {
    const cap = typeof window !== 'undefined' && window.Capacitor;
    const h = cap?.Plugins?.Haptics;
    if (h?.impact) {
      await h.impact({ style: style.toUpperCase() });
      return true;
    }
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(style === 'heavy' ? 25 : 10);
      return true;
    }
  } catch {}
  return false;
}

/** Keep the screen awake during live performances (iOS/Android PWA & mobile browsers). */
export async function keepAwake() {
  try {
    if (typeof navigator !== 'undefined' && navigator.wakeLock?.request) {
      return await navigator.wakeLock.request('screen');
    }
  } catch {}
  return null;
}

/** Apply safe-area and platform classes to <html> so mobile CSS adapts automatically. */
export function initMobileShell() {
  if (typeof document === 'undefined') return;
  const p = platform();
  document.documentElement.classList.add('pf-mobile', `pf-platform-${p}`);
}
