"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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

export function SignInProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // Where the visitor lands after signing in. Only ever a path of this site.
  const [returnTo, setReturnTo] = useState("/dashboard");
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
    setOpen(true);

    params.delete("error");
    params.delete("signin");
    params.delete("callbackUrl");
    const query = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : ""));
  }, []);

  return (
    <SignInContext.Provider value={value}>
      {children}
      <SignInModal isOpen={open} onClose={() => setOpen(false)} returnTo={returnTo} />
    </SignInContext.Provider>
  );
}
