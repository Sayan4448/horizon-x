import { useEffect, useRef } from "react";

/**
 * Appelle `fetch` toutes les `ms` millisecondes (jamais deux appels en parallèle),
 * en pause tant que la fenêtre est cachée ou réduite.
 */
export function usePoll<T>(fetch: () => Promise<T>, ms: number, onData: (value: T) => void, onError?: (e: unknown) => void) {
  const callbacks = useRef({ fetch, onData, onError });
  callbacks.current = { fetch, onData, onError };

  useEffect(() => {
    let timer: number | undefined;
    let inFlight = false;
    let stopped = false;

    const tick = async () => {
      timer = undefined;
      inFlight = true;
      try {
        const value = await callbacks.current.fetch();
        if (!stopped) callbacks.current.onData(value);
      } catch (e) {
        if (!stopped) callbacks.current.onError?.(e);
      }
      inFlight = false;
      if (!stopped && !document.hidden) timer = window.setTimeout(tick, ms);
    };

    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        timer = undefined;
      } else if (!inFlight && timer === undefined) tick();
    };

    document.addEventListener("visibilitychange", onVisibility);
    if (!document.hidden) tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ms]);
}
