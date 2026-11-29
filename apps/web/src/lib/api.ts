import type { Donation, DonorProfile, DonorProfileInput, DonorRequest, User } from "./types";

/*
 * Typed client for the Pulse API.
 *
 * Auth is cookie-only: the API sets httpOnly access + refresh cookies, so this code never sees a
 * token. Every call sends `credentials: "include"`. When the 15-minute access cookie expires, the
 * first 401 triggers one POST /auth/refresh; calls that fail at the same time wait on that same
 * refresh instead of each starting their own, then retry once.
 */

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

/** Error from the API's central error handler: { error: { code, message, details } }. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const isApiError = (err: unknown, code?: string): err is ApiError =>
  err instanceof ApiError && (code === undefined || err.code === code);

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time. Resolves false if the session is gone (refresh token expired/revoked). */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API_URL}/auth/refresh`, { method: "POST", credentials: "include" })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

interface Options {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  /** Auth endpoints must not trigger a refresh themselves. */
  skipRefresh?: boolean;
}

async function call<T>(path: string, { method = "GET", body, skipRefresh = false }: Options = {}): Promise<T> {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  let res: Response;
  try {
    res = await send();
    if (res.status === 401 && !skipRefresh && (await refreshSession())) res = await send();
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach Pulse right now. Check your connection and try again.");
  }

  if (res.status === 204) return undefined as T;
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? "ERROR", err?.message ?? "Something went wrong", err?.details);
  }
  return json as T;
}

export const api = {
  auth: {
    me: () => call<{ user: User }>("/auth/me").then((r) => r.user),
    login: (email: string, password: string) =>
      call<{ user: User }>("/auth/login", { method: "POST", body: { email, password }, skipRefresh: true }).then(
        (r) => r.user,
      ),
    registerDonor: (input: { name: string; email: string; phone: string; password: string }) =>
      call<{ user: User }>("/auth/register", {
        method: "POST",
        body: { ...input, role: "DONOR" },
        skipRefresh: true,
      }).then((r) => r.user),
    logout: () => call<void>("/auth/logout", { method: "POST", skipRefresh: true }),
  },

  donor: {
    /** 404 NOT_FOUND until onboarding is done. */
    profile: () => call<{ profile: DonorProfile }>("/donors/me").then((r) => r.profile),
    saveProfile: (input: DonorProfileInput) =>
      call<{ profile: DonorProfile }>("/donors/me", { method: "PUT", body: input }).then((r) => r.profile),
    setAvailability: (isAvailable: boolean) =>
      call<{ profile: DonorProfile }>("/donors/me/availability", { method: "PUT", body: { isAvailable } }).then(
        (r) => r.profile,
      ),
    alerts: () => call<{ alerts: DonorRequest[] }>("/donors/me/alerts").then((r) => r.alerts),
    donations: () => call<{ donations: Donation[] }>("/donors/me/donations").then((r) => r.donations),
  },

  requests: {
    get: (id: string) => call<{ request: DonorRequest }>(`/requests/${id}`).then((r) => r.request),
    /** 409 ALREADY_COVERED / NOT_ELIGIBLE / ALREADY_COMMITTED are expected outcomes, not bugs. */
    accept: (id: string) =>
      call<{ request: DonorRequest }>(`/requests/${id}/accept`, { method: "POST" }).then((r) => r.request),
    decline: (id: string) => call<{ response: { responseId: string; status: string } }>(`/requests/${id}/decline`, { method: "POST" }),
  },
};
