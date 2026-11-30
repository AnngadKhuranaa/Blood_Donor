"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";

interface LoadState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

/**
 * Minimal client-side loader: runs `load` on mount and whenever `key` changes, ignores results
 * that arrive after unmount/key change, and exposes `reload` (for socket events) and `setData`
 * (to apply a fresh object returned by a mutation without refetching) and `update` (live patches).
 */
export function useLoad<T>(load: () => Promise<T>, key: string = "") {
  const [state, setState] = useState<LoadState<T>>({ data: undefined, error: undefined, loading: true });
  const [version, setVersion] = useState(0);
  const run = useEffectEvent(load);

  useEffect(() => {
    let live = true;
    run().then(
      (data) => live && setState({ data, error: undefined, loading: false }),
      (error: unknown) => live && setState((s) => ({ ...s, error, loading: false })),
    );
    return () => {
      live = false;
    };
  }, [key, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback((data: T) => setState({ data, error: undefined, loading: false }), []);
  /** Patch loaded data from its latest value (safe when several socket events land at once). */
  const update = useCallback(
    (fn: (data: T) => T) => setState((s) => (s.data === undefined ? s : { ...s, data: fn(s.data) })),
    [],
  );

  return { ...state, reload, setData, update };
}
