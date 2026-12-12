import { useEffect, useRef } from 'react';

/**
 * While `active`, the phone's back button closes this sheet / sub-page (by calling `close`) instead of leaving the screen.
 * Does nothing where the old app's back handling is not loaded (tests, Storybook).
 */
export function useBackLayer(active: boolean, close: () => void): void {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!active || !window.pushBackLayer) {
      return undefined;
    }
    return window.pushBackLayer(() => closeRef.current());
  }, [active]);
}
