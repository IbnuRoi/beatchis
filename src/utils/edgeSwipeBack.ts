import { useEffect, useRef } from 'react';

type BackHandler = () => void;

const backStack: { id: symbol; fn: BackHandler }[] = [];

export function getActiveEdgeBackHandler(): BackHandler | null {
  return backStack.length > 0 ? backStack[backStack.length - 1].fn : null;
}

/**
 * Registers an iOS left-edge swipe-back handler while a pushed detail view is mounted.
 */
export function useEdgeSwipeBack(onBack?: BackHandler): void {
  const fnRef = useRef(onBack);
  fnRef.current = onBack;

  useEffect(() => {
    if (!onBack) return;
    const id = Symbol('edge-back');
    backStack.push({
      id,
      fn: () => fnRef.current?.(),
    });
    return () => {
      const idx = backStack.findIndex((item) => item.id === id);
      if (idx !== -1) backStack.splice(idx, 1);
    };
  }, [Boolean(onBack)]);
}
