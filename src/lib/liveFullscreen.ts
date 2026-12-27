// Helper utilities to reliably enter/exit actual fullscreen + native landscape mode
// during live classes, including optional Android WebView bridge hooks for APK wrappers.
// NOTE: CSS 90° rotation is intentionally NOT used as a fake substitute for real orientation.

const ACTIVE_CLASS = 'live-fullscreen-active';

export interface EdunovaAndroidBridge {
  enterLandscapeFullscreen?: () => void;
  exitLandscapeFullscreen?: () => void;
  lockLandscape?: () => void;
  unlockOrientation?: () => void;
  setOrientation?: (orientation: 'landscape' | 'portrait' | 'sensor') => void;
  setFullscreen?: (enabled: boolean) => void;
}

declare global {
  interface Window {
    EdunovaAndroid?: EdunovaAndroidBridge;
    AndroidBridge?: EdunovaAndroidBridge;
  }
}

function getAndroidBridge(): EdunovaAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  if (window.EdunovaAndroid && typeof window.EdunovaAndroid === 'object') {
    return window.EdunovaAndroid;
  }
  if (window.AndroidBridge && typeof window.AndroidBridge === 'object') {
    return window.AndroidBridge;
  }
  return null;
}

export interface OrientationCapabilities {
  hasNativeBridge: boolean;
  hasOrientationLock: boolean;
  hasFullscreenApi: boolean;
  isEmbeddedWebView: boolean;
  canForceLandscape: boolean;
}

export function getOrientationCapabilities(): OrientationCapabilities {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      hasNativeBridge: false,
      hasOrientationLock: false,
      hasFullscreenApi: false,
      isEmbeddedWebView: false,
      canForceLandscape: false,
    };
  }
  const bridge = getAndroidBridge();
  const hasNativeBridge = Boolean(
    bridge &&
      (typeof bridge.enterLandscapeFullscreen === 'function' ||
        typeof bridge.lockLandscape === 'function' ||
        typeof bridge.setOrientation === 'function')
  );
  const ori = (screen as Screen & { orientation?: ScreenOrientation & { lock?: (o: string) => Promise<void> } })
    ?.orientation;
  const hasOrientationLock = Boolean(ori && typeof ori.lock === 'function');
  const el = document.documentElement as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  const hasFullscreenApi = Boolean(
    typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'
  );
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isEmbeddedWebView =
    /; wv\)/i.test(ua) ||
    (/Android/i.test(ua) && /Version\/\d+\.\d+.*Chrome/i.test(ua)) ||
    /\b(Web2APK|WebIntoApp|Median|GoNative|AppGeyser|Sketchware)\b/i.test(ua);

  return {
    hasNativeBridge,
    hasOrientationLock,
    hasFullscreenApi,
    isEmbeddedWebView,
    canForceLandscape: hasNativeBridge || (hasOrientationLock && !isEmbeddedWebView),
  };
}

export function isNativeFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    mozFullScreenElement?: Element | null;
    msFullscreenElement?: Element | null;
  };
  return Boolean(
    doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement
  );
}

export function addFullscreenChangeListener(handler: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const events = [
    'fullscreenchange',
    'webkitfullscreenchange',
    'mozfullscreenchange',
    'MSFullscreenChange',
  ];
  events.forEach((ev) => document.addEventListener(ev, handler));
  return () => {
    events.forEach((ev) => document.removeEventListener(ev, handler));
  };
}

export async function lockLandscapeOrientation(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return false;

  // 1. Prefer native Android APK bridge when wrapped with EdunovaAndroid / AndroidBridge
  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      if (typeof bridge.lockLandscape === 'function') {
        bridge.lockLandscape();
        return true;
      }
      if (typeof bridge.setOrientation === 'function') {
        bridge.setOrientation('landscape');
        return true;
      }
    } catch {
      // Fall through to standard Web API
    }
  }

  // 2. Standard Screen Orientation API
  try {
    const ori = (screen as Screen & {
      orientation?: ScreenOrientation & { lock?: (o: string) => Promise<void> };
    }).orientation;
    if (ori && typeof ori.lock === 'function') {
      await ori.lock('landscape');
      return true;
    }
  } catch {
    // Some browsers require active fullscreen first or block lock() in iframes / iOS / WebViews
  }

  // 3. Legacy prefixed APIs
  try {
    const scr = screen as Screen & {
      lockOrientation?: (o: string | string[]) => boolean;
      mozLockOrientation?: (o: string | string[]) => boolean;
      msLockOrientation?: (o: string | string[]) => boolean;
    };
    const legacyLock = scr.lockOrientation || scr.mozLockOrientation || scr.msLockOrientation;
    if (typeof legacyLock === 'function') {
      return Boolean(legacyLock.call(scr, 'landscape'));
    }
  } catch {
    // ignore
  }
  return false;
}

export function unlockOrientation(): void {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return;

  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      if (typeof bridge.unlockOrientation === 'function') {
        bridge.unlockOrientation();
      } else if (typeof bridge.setOrientation === 'function') {
        bridge.setOrientation('sensor');
      }
    } catch {
      // ignore
    }
  }

  try {
    const ori = (screen as Screen & {
      orientation?: ScreenOrientation & { unlock?: () => void };
    }).orientation;
    if (ori && typeof ori.unlock === 'function') {
      ori.unlock();
    }
  } catch {
    // ignore
  }
  try {
    const scr = screen as Screen & {
      unlockOrientation?: () => boolean;
      mozUnlockOrientation?: () => boolean;
      msUnlockOrientation?: () => boolean;
    };
    const legacyUnlock =
      scr.unlockOrientation || scr.mozUnlockOrientation || scr.msUnlockOrientation;
    if (typeof legacyUnlock === 'function') {
      legacyUnlock.call(scr);
    }
  } catch {
    // ignore
  }
}

export function setLiveChromeHidden(hidden: boolean): void {
  if (typeof document === 'undefined') return;
  if (hidden) {
    document.documentElement.classList.add(ACTIVE_CLASS);
    document.body.classList.add(ACTIVE_CLASS);
  } else {
    document.documentElement.classList.remove(ACTIVE_CLASS);
    document.body.classList.remove(ACTIVE_CLASS);
  }
}

/**
 * Triggers real fullscreen + landscape mode. Call directly inside a user tap/click
 * handler so mobile browsers honor transient user activation.
 */
export function enterLiveFullscreenAndLandscape(target?: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  setLiveChromeHidden(true);

  // Native Android wrapper path (forces real Activity landscape + immersive fullscreen)
  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      if (typeof bridge.enterLandscapeFullscreen === 'function') {
        bridge.enterLandscapeFullscreen();
        return Promise.resolve(true);
      }
      if (typeof bridge.setFullscreen === 'function') {
        bridge.setFullscreen(true);
      }
    } catch {
      // fall through to Web APIs
    }
  }

  if (isNativeFullscreen()) {
    return lockLandscapeOrientation();
  }

  const el = (target || document.documentElement) as HTMLElement & {
    requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
    webkitRequestFullscreen?: () => Promise<void> | void;
    mozRequestFullScreen?: () => Promise<void> | void;
    msRequestFullscreen?: () => Promise<void> | void;
  };

  try {
    let fsPromise: Promise<void> | void | undefined;
    if (typeof el.requestFullscreen === 'function') {
      try {
        fsPromise = el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      } catch {
        fsPromise = el.requestFullscreen();
      }
    } else if (typeof el.webkitRequestFullscreen === 'function') {
      fsPromise = el.webkitRequestFullscreen();
    } else if (typeof el.mozRequestFullScreen === 'function') {
      fsPromise = el.mozRequestFullScreen();
    } else if (typeof el.msRequestFullscreen === 'function') {
      fsPromise = el.msRequestFullscreen();
    }

    if (fsPromise && typeof (fsPromise as Promise<void>).then === 'function') {
      return (fsPromise as Promise<void>)
        .then(() => lockLandscapeOrientation())
        .catch(() => lockLandscapeOrientation());
    }
  } catch {
    // Fallback below still attempts orientation lock while keeping in-app fullscreen active
  }

  return lockLandscapeOrientation();
}

export async function exitLiveFullscreenAndLandscape(): Promise<void> {
  if (typeof document === 'undefined') return;
  setLiveChromeHidden(false);

  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      if (typeof bridge.exitLandscapeFullscreen === 'function') {
        bridge.exitLandscapeFullscreen();
      } else if (typeof bridge.setFullscreen === 'function') {
        bridge.setFullscreen(false);
      }
    } catch {
      // ignore
    }
  }

  unlockOrientation();

  if (!isNativeFullscreen()) return;

  const doc = document as Document & {
    exitFullscreen?: () => Promise<void>;
    webkitExitFullscreen?: () => Promise<void> | void;
    mozCancelFullScreen?: () => Promise<void> | void;
    msExitFullscreen?: () => Promise<void> | void;
  };

  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    } else if (typeof doc.mozCancelFullScreen === 'function') {
      await doc.mozCancelFullScreen();
    } else if (typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
    }
  } catch {
    // ignore
  }
}

export function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}
