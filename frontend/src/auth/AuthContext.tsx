import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiRequest, type UserRole } from "../api/client";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export type OAuthProviderKey = "google" | "azure" | "github";

/** Minimal profile collected during registration and stored as Supabase user_metadata.
 *  The backend consumes `full_name`; roles are never accepted from client metadata. */
export interface SignUpProfile {
  fullName: string;
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  authProvider: "email" | "google" | "microsoft" | "github" | "supabase";
  token: string | null;
  previewOnly: boolean;
}

interface BootstrapResponse {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  auth_provider: string;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  authError: string | null;
  supabaseReady: boolean;
  signInWithOAuth: (provider: OAuthProviderKey) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, profile: SignUpProfile) => Promise<string | null>;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  const hydrateFromBackend = async (accessToken: string, fallbackEmail: string) => {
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
      });
      setAuthError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load account profile from API.";
      setAuthError(msg);
      setUser(null);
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

  const signInWithEmail = async (email: string, password: string) => {
    if (!supabase) {
      setAuthError("Supabase Auth is not configured in frontend/.env yet.");
      return;
    }
    setAuthError(null);
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      // Supabase returns the same opaque message for unknown users and wrong
      // passwords; guide first-time users toward registration instead.
      setAuthError(
        error.message === "Invalid login credentials"
          ? "Invalid email or password. If you are new to EcoLearn, create your account first — registration takes under a minute."
          : error.message
      );
      setLoading(false);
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
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: profile.fullName } },
    });
    if (error) {
      setAuthError(error.message);
      return null;
    }
    if (!data.session) {
      return "Check your email inbox to confirm your account before signing in.";
    }
    return null;
  };

  const signInPreview = (
    role: UserRole,
    provider: SessionUser["authProvider"],
    email?: string
  ) => {
    setAuthError(null);
    setUser({
      id: `preview-${role}`,
      email: email?.trim() || `${role}@mnuc.ac.ke`,
      displayName: ROLE_LABELS[role],
      role,
      authProvider: provider,
      token: null,
      previewOnly: true,
    });
  };

  const signOut = async () => {
    setAuthError(null);
    if (supabase && user && !user.previewOnly) {
      await supabase.auth.signOut();
    }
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
