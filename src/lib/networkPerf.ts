interface NetworkConnectionInfo {
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export function isLiteNetworkMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-lite-net') === '1';
}

export function detectLiteDeviceOrNetwork(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    connection?: NetworkConnectionInfo;
    deviceMemory?: number;
  };
  const conn = nav.connection;
  const eff = conn?.effectiveType || '';
  const slowNet = Boolean(conn?.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
  const lowMemory = typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 3;
  const lowCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4;
  return slowNet || lowMemory || (lowCores && typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4);
}

export function initNetworkPerfMode(): () => void {
  if (typeof document === 'undefined') return () => {};
  const apply = () => {
    const lite = detectLiteDeviceOrNetwork();
    if (lite) {
      document.documentElement.setAttribute('data-lite-net', '1');
    } else {
      document.documentElement.removeAttribute('data-lite-net');
    }
  };
  apply();
  const conn = (navigator as Navigator & { connection?: NetworkConnectionInfo }).connection;
  if (conn?.addEventListener) {
    conn.addEventListener('change', apply);
    return () => {
      conn.removeEventListener?.('change', apply);
    };
  }
  return () => {};
}
