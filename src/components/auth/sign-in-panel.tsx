"use client";

import { useState } from "react";
import { ResetRequestForm } from "./reset-request-form";
import { SignInForm } from "./sign-in-form";

/** SCR-01: the sign-in form, or its "Reset password" state after "Forgot password?" (AC-40). */
export function SignInPanel({ next = null }: { next?: string | null }) {
  const [mode, setMode] = useState<"sign-in" | "reset">("sign-in");
  return mode === "sign-in" ? (
    <SignInForm next={next} onForgotPassword={() => setMode("reset")} />
  ) : (
    <ResetRequestForm onBack={() => setMode("sign-in")} />
  );
}
