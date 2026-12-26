"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import SignInModal from "../components/layout/SignInModal";

const SignInContext = createContext<{ openSignIn: (returnTo?: string) => void }>({ openSignIn: () => {} });

export const useSignIn = () => useContext(SignInContext);

// What next-auth puts in ?error= when a sign-in does not go through.
const ERRORS: Record<string, string> = {
  OAuthAccountNotLinked: "That email already signs in another way. Use the button you used before.",
  AccessDenied: "The sign-in was cancelled.",
  SessionRequired: "Sign in to open your dashboard.",
};

// Set while an account is being switched, so a try that is cancelled at the
// provider comes back to the same question.
const SWITCHING = "avadhi:switching";
const switching = {
  get: () => {
    try {
      return window.sessionStorage.getItem(SWITCHING) !== null;
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) window.sessionStorage.setItem(SWITCHING, "1");
      else window.sessionStorage.removeItem(SWITCHING);
    } catch {
      // It is then only known until the page is left.
    }
  },
};

export function SignInProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [open, setOpen] = useState(false);
  // Where the visitor lands after signing in. Only ever a path of this site.
  const [returnTo, setReturnTo] = useState("/dashboard");
  // After "Switch account" the provider asks which one, instead of taking the last again.
  const [choose, setChoose] = useState(false);
  const openSignIn = useCallback((path?: string) => {
    setReturnTo(path?.startsWith("/") && !path.startsWith("//") ? path : "/dashboard");
    setOpen(true);
  }, []);
  const value = useMemo(() => ({ openSignIn }), [openSignIn]);

  // The site's own sign-in "page" is the home page with this dialog, so a
  // failed or required sign-in lands here with a note in the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const error = params.get("error");
    const wanted = params.has("signin");
    if (!error && !wanted) return;

    if (error) toast.error(ERRORS[error] ?? "Sign-in did not go through. Try again.");
    if (params.get("signin") === "switch" || switching.get()) {
      switching.set(true);
      setChoose(true);
      // An invitation is switched for on its own page, and goes on there.
      if (window.location.pathname !== "/") setReturnTo(window.location.pathname);
    }
    setOpen(true);

    params.delete("error");
    params.delete("signin");
    params.delete("callbackUrl");
    const query = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : ""));
  }, []);

  // Signed in, here or in another tab: there is nothing left to ask.
  useEffect(() => {
    if (status !== "authenticated") return;
    setOpen(false);
    setChoose(false);
    switching.set(false);
  }, [status]);

  return (
    <SignInContext.Provider value={value}>
      {children}
      {/* Never over a session: next-auth would link the account picked here to the one signed in. */}
      <SignInModal isOpen={open && status === "unauthenticated"} onClose={() => setOpen(false)} returnTo={returnTo} choose={choose} />
    </SignInContext.Provider>
  );
}
