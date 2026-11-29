"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, refreshSession } from "./api";
import type { ResponseStatus } from "./types";

/*
 * Socket.io client for donors. The API authenticates the handshake with the same httpOnly access
 * cookie as REST (withCredentials sends it), and puts DONOR sockets in the `donor:{userId}` room.
 *
 * Events (apps/api/src/realtime/socket.ts):
 *   alert:new        { requestId }                          -> open the full-screen alert
 *   response:update  { requestId, responseId, status }      -> screens refetch what they show
 *
 * Payloads are ids and statuses only; screens refetch over REST, which applies privacy rules.
 */

export type DonorEvent =
  | { type: "alert:new"; requestId: string }
  | { type: "response:update"; requestId: string; responseId: string; status: ResponseStatus };

interface ServerToClient {
  "alert:new": (p: { requestId: string }) => void;
  "response:update": (p: { requestId: string; responseId: string; status: ResponseStatus }) => void;
}

type Listener = (e: DonorEvent) => void;

interface Realtime {
  connected: boolean;
  subscribe: (fn: Listener) => () => void;
}

const RealtimeContext = createContext<Realtime | null>(null);

/** Socket.io lives at the API origin, not under /api. */
const SOCKET_URL = new URL(API_URL).origin;

export function DonorRealtimeProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  // Stable for the provider's lifetime, so consumers subscribe once.
  const [{ listeners, subscribe }] = useState(() => {
    const listeners = new Set<Listener>();
    const subscribe = (fn: Listener) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    };
    return { listeners, subscribe };
  });

  const onAlert = useEffectEvent((requestId: string) => {
    // The one moment the app interrupts: take the donor straight to the alert.
    navigator.vibrate?.([200, 100, 200]);
    router.push(`/donor/requests/${requestId}`);
  });

  useEffect(() => {
    const socket: Socket<ServerToClient> = io(SOCKET_URL, { withCredentials: true });
    const emit = (e: DonorEvent) => listeners.forEach((fn) => fn(e));
    let refreshAttempts = 0;

    socket.on("connect", () => {
      refreshAttempts = 0;
      setConnected(true);
    });
    socket.on("disconnect", () => setConnected(false));
    // An auth rejection in server middleware is not retried by socket.io: the access cookie has
    // probably expired, so refresh it once and reconnect. Other errors use socket.io's backoff.
    socket.on("connect_error", (err) => {
      if (err.message !== "UNAUTHORIZED" || refreshAttempts++ > 0) return;
      void refreshSession().then((ok) => ok && socket.connect());
    });

    socket.on("alert:new", ({ requestId }) => {
      emit({ type: "alert:new", requestId });
      onAlert(requestId);
    });
    socket.on("response:update", (p) => emit({ type: "response:update", ...p }));

    return () => {
      socket.disconnect();
    };
  }, [listeners]);

  const value = useMemo(() => ({ connected, subscribe }), [connected, subscribe]);
  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

/** Run `handler` for every donor event while the component is mounted. */
export function useDonorEvents(handler: Listener) {
  const ctx = useContext(RealtimeContext);
  const onEvent = useEffectEvent(handler);
  const subscribe = ctx?.subscribe;
  useEffect(() => subscribe?.((e) => onEvent(e)), [subscribe]);
}

export function useRealtimeStatus(): boolean {
  return useContext(RealtimeContext)?.connected ?? false;
}
