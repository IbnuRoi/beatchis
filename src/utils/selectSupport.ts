import { Capacitor } from '@capacitor/core';

/**
 * Checks whether CSS `appearance: base-select` + `<selectedcontent>` is safe to use.
 * Always disabled on Capacitor native apps and Apple WebKit (iOS/iPadOS/Safari),
 * where WebKit may report `CSS.supports('appearance', 'base-select') === true`
 * while failing to render `<selectedcontent>` text inside React-controlled selects.
 */
export function supportsCustomBaseSelect(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  if (Capacitor.isNativePlatform()) {
    return false;
  }

  const ua = navigator.userAgent || '';
  const isIOSDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOSDevice) {
    return false;
  }

  const isSafariWebKit =
    /AppleWebKit/i.test(ua) &&
    !/Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|Android/i.test(ua);
  if (isSafariWebKit) {
    return false;
  }

  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('appearance', 'base-select')
  );
}
