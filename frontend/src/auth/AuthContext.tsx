import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  apiRequest,
  selectWorkspaceRole,
  type SelfSelectableRole,
  type UserRole,
} from "../api/client";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export type OAuthProviderKey = "google" | "azure" | "github";

/** Minimal profile collected during registration and stored as Supabase user_metadata.
 *  The backend consumes `full_name` and `requested_role` (validated server-side
 *  against the non-privileged allowlist); it never accepts 'admin' from a client. */
export interface SignUpProfile {
  fullName: string;
  requestedRole: SelfSelectableRole;
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  authProvider: "email" | "google" | "microsoft" | "github" | "supabase";
  token: string | null;
  previewOnly: boolean;
  /** True for freshly provisioned accounts that still owe their one-time
   *  workspace-role choice (OAuth signups). Blocks the workspace until done. */
  roleSelectionPending: boolean;
}

interface BootstrapResponse {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  auth_provider: string;
  role_selection_pending?: boolean;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  authError: string | null;
  supabaseReady: boolean;
  signInWithOAuth: (provider: OAuthProviderKey) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<"signed_in" | "confirmation_required" | "error">;
  signUpWithEmail: (email: string, password: string, profile: SignUpProfile) => Promise<string | null>;
  resendSignupConfirmation: (email: string) => Promise<boolean>;
  submitWorkspaceRole: (role: SelfSelectableRole) => Promise<boolean>;
  updateDisplayName: (fullName: string) => void;
  signInPreview: (role: UserRole, provider: SessionUser["authProvider"], email?: string) => void;
  signOut: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ROLE_LABELS: Record<UserRole, string> = {
  student: "Student",
  educator: "Educator",
  waste_staff: "Waste staff",
  facilities_staff: "Facilities staff",
  management: "Management",
  admin: "Administrator",
};

/** One-line capability summaries aligned with docs/PRODUCT_SPEC.md §2. */
export const ROLE_DESCRIPTIONS: Record<Exclude<UserRole, "admin">, string> = {
  student: "Learn, complete assessments, identify waste, and join challenges.",
  educator: "Access learning content and monitor student learning progress.",
  waste_staff: "Record waste collection and handling, and recovery evidence.",
  facilities_staff: "Record water & electricity readings and monitor conservation.",
  management: "View sustainability performance, trends, alerts, and reports.",
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  // Supabase fires INITIAL_SESSION and SIGNED_IN back-to-back after signup,
  // and TOKEN_REFRESHED later. Hydrating once per token avoids paying the
  // backend round-trip several times in a row (noticeable on high-latency
  // links to the managed database region).
  const lastHydratedToken = useRef<string | null>(null);

  const hydrateFromBackend = async (accessToken: string, fallbackEmail: string) => {
    if (lastHydratedToken.current === accessToken) return;
    lastHydratedToken.current = accessToken;
    setLoading(true);
    try {
      const profile = await apiRequest<BootstrapResponse>(
        "/api/auth/bootstrap",
        { method: "POST" },
        accessToken
      );
      setUser({
        id: profile.id,
        email: profile.email || fallbackEmail,
        displayName: profile.full_name || ROLE_LABELS[profile.role],
        role: profile.role,
        authProvider: "supabase",
        token: accessToken,
        previewOnly: false,
        roleSelectionPending: profile.role_selection_pending ?? false,
      });
      setAuthError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load account profile from API.";
      setAuthError(msg);
      setUser(null);
      // Allow a later auth event with the same token to retry hydration.
      lastHydratedToken.current = null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      if (data.session?.access_token) {
        void hydrateFromBackend(data.session.access_token, data.session.user.email || "");
      } else {
        setLoading(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (session?.access_token) {
        void hydrateFromBackend(session.access_token, session.user.email || "");
      } else {
        setUser((prev) => (prev?.previewOnly ? prev : null));
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signInWithOAuth = async (provider: OAuthProviderKey) => {
    if (!supabase) {
      setAuthError("Supabase Auth is not configured in frontend/.env yet.");
      return;
    }
    setAuthError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin },
    });
    if (error) setAuthError(error.message);
  };

  const signInWithEmail = async (
    email: string,
    password: string
  ): Promise<"signed_in" | "confirmation_required" | "error"> => {
    if (!supabase) {
      setAuthError("Supabase Auth is not configured in frontend/.env yet.");
      return "error";
    }
    setAuthError(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        if (/email not confirmed/i.test(error.message)) {
          setAuthError("Confirm your email address before signing in. You can request another confirmation link below.");
          setLoading(false);
          return "confirmation_required";
        }
        // Supabase returns the same opaque message for unknown users and wrong
        // passwords; guide first-time users toward registration instead.
        setAuthError(
          error.message === "Invalid login credentials"
            ? "Invalid email or password. If you are new to EcoLearn, create your account first."
            : error.message
        );
        setLoading(false);
        return "error";
      }
      return "signed_in";
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to sign in. Check your connection and try again.");
      setLoading(false);
      return "error";
    }
  };

  const signUpWithEmail = async (
    email: string,
    password: string,
    profile: SignUpProfile
  ): Promise<string | null> => {
    if (!supabase) {
      setAuthError("Supabase Auth is not configured in frontend/.env yet.");
      return null;
    }
    setAuthError(null);
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: profile.fullName, requested_role: profile.requestedRole },
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) {
        setAuthError(error.message);
        setLoading(false);
        return null;
      }
      if (!data.session) {
        setLoading(false);
        return "Account request received. Check your email for a confirmation link before signing in.";
      }
      // A new session triggers the auth listener, which keeps loading active
      // until the backend provisions and returns the student's profile.
      return null;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to create your account. Check your connection and try again.");
      setLoading(false);
      return null;
    }
  };

  const resendSignupConfirmation = async (email: string): Promise<boolean> => {
    if (!supabase) {
      setAuthError("Supabase Auth is not configured in frontend/.env yet.");
      return false;
    }
    setAuthError(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) {
        setAuthError(error.message);
        return false;
      }
      return true;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to request another confirmation email.");
      return false;
    } finally {
      setLoading(false);
    }
  };

  /** One-time server-validated workspace-role choice for newly provisioned
   *  accounts (OAuth signups). The backend enforces the non-privileged
   *  allowlist and locks the choice after the first success. */
  const submitWorkspaceRole = async (role: SelfSelectableRole): Promise<boolean> => {
    if (!user?.token) {
      setAuthError("Your session is missing an access token. Sign in again and retry.");
      return false;
    }
    setAuthError(null);
    setLoading(true);
    try {
      const updated = await selectWorkspaceRole(user.token, role);
      setUser((previous) =>
        previous
          ? {
              ...previous,
              role: updated.role,
              roleSelectionPending: updated.role_selection_pending,
            }
          : previous
      );
      return true;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not save your workspace role.");
      return false;
    } finally {
      setLoading(false);
    }
  };

  const updateDisplayName = (fullName: string) => {
    setUser((previous) =>
      previous ? { ...previous, displayName: fullName } : previous
    );
  };

  const signInPreview = (
    role: UserRole,
    provider: SessionUser["authProvider"],
    email?: string
  ) => {
    setAuthError(null);
    setUser({
      id: `preview-${role}`,
      email: email?.trim() || `${role}@example.invalid`,
      displayName: ROLE_LABELS[role],
      role,
      authProvider: provider,
      token: null,
      previewOnly: true,
      roleSelectionPending: false,
    });
  };

  const signOut = async () => {
    setAuthError(null);
    if (supabase && user && !user.previewOnly) {
      await supabase.auth.signOut();
    }
    // Allow the next sign-in to re-hydrate even if it reuses a cached token.
    lastHydratedToken.current = null;
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authError,
        supabaseReady: isSupabaseConfigured,
        signInWithOAuth,
        signInWithEmail,
        signUpWithEmail,
        resendSignupConfirmation,
        submitWorkspaceRole,
        updateDisplayName,
        signInPreview,
        signOut,
        clearError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
