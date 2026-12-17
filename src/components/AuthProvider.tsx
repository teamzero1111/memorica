"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useRef,
  Suspense,
} from "react";
import { UserDTO } from "@/lib/types";
import { loadAuthStatus, HostedWeddingSummary, InvitedWeddingSummary } from "@/lib/auth-status";
export type { HostedWeddingSummary, InvitedWeddingSummary } from "@/lib/auth-status";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import WhatsAppNumberGate from "@/components/auth/WhatsAppNumberGate";
import PendingRsvpPrompt from "@/components/invitations/PendingRsvpPrompt";
import { CheckCircle2, Lock, X } from "lucide-react";

export interface AuthModalOptions {
  title?: string;
  subtitle?: string;
  dismissLabel?: string;
  returnTo?: string;
  claimInviteToken?: string;
  prefillName?: string;
  prefillEmail?: string;
  prefillPhone?: string;
  onSuccess?: (user: UserDTO) => void;
}

interface AuthContextValue {
  user: UserDTO | null;
  hostedWeddings: HostedWeddingSummary[];
  invitedWeddings: InvitedWeddingSummary[];
  loading: boolean;
  googleOAuthConfigured: boolean | null;
  refreshAuth: (quiet?: boolean, identityOnly?: boolean) => Promise<UserDTO | null | undefined>;
  signOut: () => Promise<void>;
  openAuthModal: (options?: AuthModalOptions) => void;
  closeAuthModal: () => void;
  authModalOpen: boolean;
  editContactDetails: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [hostedWeddings, setHostedWeddings] = useState<HostedWeddingSummary[]>(
    []
  );
  const [invitedWeddings, setInvitedWeddings] = useState<
    InvitedWeddingSummary[]
  >([]);
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState<boolean | null>(null);
  const [authError, setAuthError] = useState("");
  const [signInSession, setSignInSession] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const lastVerifiedUserId = useRef<string | undefined>();
  const authRequest = useRef(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalOptions, setModalOptions] = useState<AuthModalOptions>({});
  const [profileOpen, setProfileOpen] = useState(false);
  const authDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (modalOpen) authDialog.current?.showModal(); }, [modalOpen]);

  const refreshAuth = useCallback(async (quiet = false, identityOnly = false) => {
    const requestId = ++authRequest.current;
    if (!quiet) setLoading(true);
    setAuthError("");
    try {
      const status = await loadAuthStatus(fetch, identityOnly);
      if (requestId !== authRequest.current) return;
      setGoogleOAuthConfigured(status.googleOAuthConfigured);
      if (status.session) {
        const data = status.session;
        setUser(data.user);
        setSignInSession(data.signInSession || null);
        if (!data.dashboardUnavailable || lastVerifiedUserId.current !== data.user?.id) {
          setHostedWeddings(data.hostedWeddings);
          setInvitedWeddings(data.invitedWeddings);
        }
        lastVerifiedUserId.current = data.user?.id;
        try {
          if (data.user) window.localStorage.setItem("wm_cached_user", JSON.stringify(data.user));
          else window.localStorage.removeItem("wm_cached_user");
        } catch { /* Storage restrictions must not prevent sign-in. */ }
        return data.user;
      } else {
        setAuthError("We couldn’t load your account. Please try again.");
      }
    } finally {
      if (requestId === authRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);
  const awaitingAccess = invitedWeddings.some(event => event.myRsvpStatus === "yes" && event.myAccessStatus === "pending");
  useEffect(()=>{
    if (!user) return;
    const refresh=()=>{if(!document.hidden)void refreshAuth(true);};
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    const timer=awaitingAccess?setInterval(refresh,15000):null;
    return()=>{window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);if(timer)clearInterval(timer);};
  },[user?.id,awaitingAccess,refreshAuth]);


  const signOut = useCallback(async () => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("wm_cached_user");
    }
    await fetch("/api/auth/session", {
      method: "DELETE",
      credentials: "same-origin",
    });
    ++authRequest.current;
    lastVerifiedUserId.current = undefined;
    setLoading(false);
    setUser(null);
    setSignInSession(null);
    setHostedWeddings([]);
    setInvitedWeddings([]);
  }, []);

  const openAuthModal = useCallback((options?: AuthModalOptions) => {
    setModalOptions(options || {});
    setModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        hostedWeddings,
        invitedWeddings,
        loading,
        googleOAuthConfigured,
        refreshAuth,
        signOut,
        openAuthModal,
        closeAuthModal,
        authModalOpen: modalOpen,
        editContactDetails: () => setProfileOpen(true),
      }}
    >
      {children}

      <WhatsAppNumberGate forceOpen={profileOpen} onClose={() => setProfileOpen(false)}/>
      <Suspense fallback={null}><PendingRsvpPrompt signInSession={signInSession} suspended={modalOpen || profileOpen}/></Suspense>

      {modalOpen && (
        <dialog ref={authDialog} onCancel={closeAuthModal} aria-label="Sign in to Memorica" className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-3xl border-0 bg-white p-0 shadow-2xl backdrop:bg-stone-950/40">
          <div className="sheet-panel relative w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#ffffff] p-5 sm:p-6 shadow-2xl border border-rose-100 space-y-5">
            <button
              type="button"
              onClick={closeAuthModal}
              className="absolute right-4 top-4 rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="space-y-1 pr-6">
              <h2 className="font-serif text-xl font-bold text-stone-900">
                {modalOptions.title || "Sign in or Create Account"}
              </h2>
              <p className="text-xs text-stone-500">
                {modalOptions.subtitle ||
                  "Continue with Google to manage your celebrations and access your invitations."}
              </p>
            </div>

            {modalOptions.claimInviteToken && (
              <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  Use the same Google account every time. The first verified
                  account to sign in from this personal invitation link claims
                  it. Confirm Yes in your RSVP to request Wedding Circle access.
                </div>
              </div>
            )}

            <GoogleSignIn
              configured={googleOAuthConfigured}
              loading={loading}
              accountError={authError}
              href={`/api/auth/google?returnTo=${encodeURIComponent(modalOptions.returnTo || (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/"))}&claimInviteToken=${encodeURIComponent(modalOptions.claimInviteToken || "")}`}
              onRetry={() => void refreshAuth()}
            />
            <p className="text-xs text-stone-500">Choose your Google account to continue. Memorica never sees your Google password.</p>
            {modalOptions.dismissLabel && <button type="button" onClick={closeAuthModal} className="min-h-11 w-full text-sm font-medium text-stone-600 underline">{modalOptions.dismissLabel}</button>}

            <div className="flex items-center justify-center gap-1.5 pt-2 border-t border-stone-100 text-[11px] text-stone-400">
              <Lock className="h-3 w-3" />
              <span>Secure sign-in • Private event access</span>
            </div>
          </div>
        </dialog>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
