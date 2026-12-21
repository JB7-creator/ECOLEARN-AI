import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, act } from "@testing-library/react";
import { useState } from "react";
import { AuthProvider, useAuth } from "./AuthContext";
import { supabase } from "../lib/supabase";

const mockResend = vi.mocked(supabase!.auth.resend);

vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      resend: vi.fn(),
      getSession: vi.fn(() => Promise.resolve({ data: { session: null } })),
      onAuthStateChange: vi.fn(() => {
        const subscription = { unsubscribe: vi.fn() };
        return { data: { subscription } };
      }),
    },
  },
}));

function Harness() {
  const { resendSignupConfirmation, authError } = useAuth();
  const [result, setResult] = useState<string | null>(null);
  const handleClick = async () => {
    const ok = await resendSignupConfirmation("user@mnuc.ac.ke");
    setResult(ok ? "true" : "false");
  };
  return (
    <div>
      <button data-testid="resend-button" onClick={handleClick}>
        Resend confirmation email
      </button>
      <span data-testid="result">{result ?? "—"}</span>
      <span data-testid="auth-error">{authError ?? ""}</span>
    </div>
  );
}

const renderWithProvider = (ui: React.ReactNode) => render(<AuthProvider>{ui}</AuthProvider>);

describe("AuthEntry resend confirmation regression", () => {
  beforeEach(() => {
    mockResend.mockReset();
  });
  afterEach(() => {
    cleanup();
  });

  it("exposes resendSignupConfirmation and returns true on success", async () => {
    mockResend.mockResolvedValue({
      data: { user: null, session: null },
      error: null,
    });

    const { getByTestId } = renderWithProvider(<Harness />);
    await act(async () => {
      fireEvent.click(getByTestId("resend-button"));
    });

    expect(getByTestId("result").textContent).toBe("true");
    expect(mockResend).toHaveBeenCalledTimes(1);
    expect(mockResend).toHaveBeenCalledWith({
      type: "signup",
      email: "user@mnuc.ac.ke",
      options: { emailRedirectTo: expect.any(String) },
    });
    expect(getByTestId("auth-error").textContent).toBe("");
  });

  it("returns false and surfaces the error when Supabase rejects the request", async () => {
    mockResend.mockResolvedValue({
      data: { user: null, session: null },
      error: new Error("rate limited") as any,
    });

    const { getByTestId } = renderWithProvider(<Harness />);
    await act(async () => {
      fireEvent.click(getByTestId("resend-button"));
    });

    expect(getByTestId("result").textContent).toBe("false");
    expect(getByTestId("auth-error").textContent).toBe("rate limited");
  });
});
