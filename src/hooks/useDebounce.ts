import { useEffect, useState } from 'react';

/**
 * Delays updating the returned value until `delayMs` has passed since the last change.
 * Prevents unnecessary filtering or API requests on every keystroke.
 */
export function useDebounce<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
