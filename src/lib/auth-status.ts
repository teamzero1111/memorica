import type { RsvpStatus, UserDTO, WeddingDTO } from "./types";

export interface HostedWeddingSummary extends WeddingDTO {
  myRole?: "owner" | "co_admin";
  stats: {
    totalGuests: number;
    invitedCount?: number;
    remainingCount?: number;
    yesCount: number;
    noCount: number;
    maybeCount: number;
    pendingCount: number;
    registeredGuests: number;
    conflictCount: number;
    updatesCount: number;
  };
}

export interface InvitedWeddingSummary extends WeddingDTO {
  myRole?: "close_family" | "guest";
  canAccessFamily?: boolean;
  canAccessSocial?: boolean;
  myRsvpStatus: RsvpStatus;
  myAccessStatus?: import("./guest-access").GuestAccessStatus;
  myInviteToken?: string;
  myWhatsAppConsentNumber?: string | null;
  myInvitationKey?: string;
  updatesCount: number;
}

interface SessionSnapshot {
  dashboardUnavailable?: boolean;
  signInSession?: string;
  user: UserDTO | null;
  hostedWeddings: HostedWeddingSummary[];
  invitedWeddings: InvitedWeddingSummary[];
}

export async function loadAuthStatus(request: typeof fetch = fetch, identityOnly = false) {
  async function read(path: string) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await request(path, { cache: "no-store", credentials: "same-origin", signal: controller.signal });
      if (!response.ok) throw new Error("Account request failed.");
      const value: unknown = await response.json();
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid account response.");
      return value as Record<string, unknown>;
    } finally { clearTimeout(timeout); }
  }

  const [configuration, session] = await Promise.allSettled([
    read("/api/auth/config"),
    read(identityOnly ? "/api/auth/session?identityOnly=1" : "/api/auth/session"),
  ]);
  const config = configuration.status === "fulfilled" ? configuration.value : null;
  let data = session.status === "fulfilled" ? session.value : null;
  if (!data && !identityOnly) {
    // A failed dashboard lookup does not tell us whether the cookie is valid.
    try { data = await read("/api/auth/session?identityOnly=1"); }
    catch { /* Report an unavailable session check to the caller. */ }
  }
  const configured = typeof config?.googleOAuthConfigured === "boolean"
    ? config.googleOAuthConfigured
    : typeof data?.googleOAuthConfigured === "boolean" ? data.googleOAuthConfigured : null;
  const validSession = data && (data.user === null ||
    (typeof data.user === "object" && data.user !== null && "id" in data.user && typeof data.user.id === "string")) &&
    Array.isArray(data.hostedWeddings) && Array.isArray(data.invitedWeddings);

  return {
    googleOAuthConfigured: configured,
    session: validSession ? data as unknown as SessionSnapshot : null,
    sessionFailed: !validSession,
  };
}
