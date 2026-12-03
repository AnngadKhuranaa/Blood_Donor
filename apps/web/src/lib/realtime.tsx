"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, refreshSession } from "./api";
import type { RequestSummary, ResponseStatus } from "./types";

/*
 * One Socket.io connection per signed-in tab, for every role. The API authenticates the
 * handshake with the same httpOnly access cookie as REST (withCredentials sends it) and joins:
 *   DONOR          -> donor:{userId}      (alert:new, response:update)
 *   HOSPITAL_STAFF -> hospital:{id}       (request:update for all of its requests)
 *   anyone allowed -> request:{id}        on "request:subscribe" (family status page)
 *
 * Payloads are ids, statuses and counts only; screens refetch over REST when they need names,
 * which applies the privacy rules (apps/api/src/realtime/socket.ts).
 */

export type PulseEvent =
  | { type: "alert:new"; requestId: string }
  | { type: "response:update"; requestId: string; responseId: string; status: ResponseStatus }
  | { type: "request:update"; summary: RequestSummary };

interface ServerToClient {
  "alert:new": (p: { requestId: string }) => void;
  "response:update": (p: { requestId: string; responseId: string; status: ResponseStatus }) => void;
  "request:update": (summary: RequestSummary) => void;
}

interface ClientToServer {
  "request:subscribe": (p: { requestId: string }, ack: (r: { ok: boolean }) => void) => void;
  "request:unsubscribe": (p: { requestId: string }) => void;
}

type PulseSocket = Socket<ServerToClient, ClientToServer>;
type Listener = (e: PulseEvent) => void;

interface Realtime {
  connected: boolean;
  socket: PulseSocket | null;
  subscribe: (fn: Listener) => () => void;
}

const RealtimeContext = createContext<Realtime | null>(null);

/** Socket.io lives at the API origin, not under /api. */
const SOCKET_URL = new URL(API_URL).origin;

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [socket, setSocket] = useState<PulseSocket | null>(null);
  // Stable for the provider's lifetime, so consumers subscribe once.
  const [{ listeners, subscribe }] = useState(() => {
    const listeners = new Set<Listener>();
    const subscribe = (fn: Listener) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    };
    return { listeners, subscribe };
  });

  useEffect(() => {
    const s: PulseSocket = io(SOCKET_URL, { withCredentials: true });
    const emit = (e: PulseEvent) => listeners.forEach((fn) => fn(e));
    let refreshAttempts = 0;

    s.on("connect", () => {
      refreshAttempts = 0;
      setConnected(true);
    });
    s.on("disconnect", () => setConnected(false));
    // An auth rejection in server middleware is not retried by socket.io: the access cookie has
    // probably expired, so refresh it once and reconnect. Other errors use socket.io's backoff.
    s.on("connect_error", (err) => {
      if (err.message !== "UNAUTHORIZED" || refreshAttempts++ > 0) return;
      void refreshSession().then((ok) => ok && s.connect());
    });

    s.on("alert:new", ({ requestId }) => emit({ type: "alert:new", requestId }));
    s.on("response:update", (p) => emit({ type: "response:update", ...p }));
    s.on("request:update", (summary) => emit({ type: "request:update", summary }));

    // Publishing the socket from its own setup effect is the point: children use it to join rooms.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [listeners]);

  const value = useMemo(() => ({ connected, socket, subscribe }), [connected, socket, subscribe]);
  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

/** Run `handler` for every realtime event while the component is mounted. */
export function useRealtimeEvents(handler: Listener) {
  const ctx = useContext(RealtimeContext);
  const onEvent = useEffectEvent(handler);
  const subscribe = ctx?.subscribe;
  useEffect(() => subscribe?.((e) => onEvent(e)), [subscribe]);
}

export function useRealtimeStatus(): boolean {
  return useContext(RealtimeContext)?.connected ?? false;
}

/** Run `handler(connected)` on every connect / disconnect of the shared socket. */
export function useRealtimeConnectionEvents(handler: (connected: boolean) => void) {
  const socket = useContext(RealtimeContext)?.socket;
  const onChange = useEffectEvent(handler);
  useEffect(() => {
    if (!socket) return;
    const up = () => onChange(true);
    const down = () => onChange(false);
    socket.on("connect", up);
    socket.on("disconnect", down);
    return () => {
      socket.off("connect", up);
      socket.off("disconnect", down);
    };
  }, [socket]);
}

/**
 * Join request:{id} rooms (for roles that aren't in a hospital room, e.g. family).
 * Rooms don't survive a reconnect, so this re-joins every time the socket (re)connects.
 */
export function useRequestRooms(requestIds: readonly string[]) {
  const ctx = useContext(RealtimeContext);
  const socket = ctx?.socket;
  const connected = ctx?.connected ?? false;
  const key = [...requestIds].sort().join(",");

  useEffect(() => {
    if (!socket || !connected || !key) return;
    const ids = key.split(",");
    for (const requestId of ids) socket.emit("request:subscribe", { requestId }, () => undefined);
    return () => {
      for (const requestId of ids) socket.emit("request:unsubscribe", { requestId });
    };
  }, [socket, connected, key]);
}

/** Donor side: the one moment the app interrupts, a new alert opens full screen. */
export function DonorAlertTakeover() {
  const router = useRouter();
  useRealtimeEvents((e) => {
    if (e.type !== "alert:new") return;
    navigator.vibrate?.([200, 100, 200]);
    router.push(`/donor/requests/${e.requestId}`);
  });
  return null;
}
