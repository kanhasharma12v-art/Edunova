// Helper utilities to reliably enter/exit true fullscreen + landscape mode
// during live classes, with safe fallbacks for iOS Safari and embedded views.

const ACTIVE_CLASS = 'live-fullscreen-active';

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
  try {
    const ori = (screen as Screen & {
      orientation?: ScreenOrientation & { lock?: (o: string) => Promise<void> };
    }).orientation;
    if (ori && typeof ori.lock === 'function') {
      await ori.lock('landscape');
      return true;
    }
  } catch {
    // Some browsers only allow lock() after fullscreen is active or block it in iframes/iOS.
  }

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
 * Must be invoked synchronously inside a user tap/click handler so mobile browsers
 * honor the transient user gesture for both requestFullscreen and orientation.lock.
 */
export function enterLiveFullscreenAndLandscape(target?: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  setLiveChromeHidden(true);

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

