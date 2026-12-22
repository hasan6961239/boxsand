import { useState } from 'react';

/**
 * For a sheet that opens on "something" (a booking, a period) and closes when
 * that becomes null. Keeps the last thing on screen while the sheet slides
 * away, and counts openings so the form inside starts clean every time
 * (use `round` as its key).
 */
export function useSheetTarget<T>(target: T | null): { shown: T | null; open: boolean; round: number } {
  const [state, setState] = useState({ target, shown: target, round: 0 });
  let current = state;
  if (target !== state.target) {
    current = {
      target,
      shown: target ?? state.shown,
      round: state.target === null && target !== null ? state.round + 1 : state.round,
    };
    setState(current);
  }
  return { shown: current.shown, open: target !== null, round: current.round };
}
