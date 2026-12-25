"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useSignIn } from "../../providers/sign-in";

/**
 * Sends signed-out visitors to the home page with the sign-in dialog open.
 * It renders its children while the session is still being checked: they show
 * saved data or their own placeholders, so the page never blanks to a spinner.
 */
export default function RequireSession({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const { openSignIn } = useSignIn();

  useEffect(() => {
    if (status !== "unauthenticated") return;
    const wanted = window.location.pathname;
    router.replace("/");
    openSignIn(wanted);
  }, [status, router, openSignIn]);

  if (status === "unauthenticated") return null;
  return <>{children}</>;
}
