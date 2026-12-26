import { signOut } from "next-auth/react";
import { toast } from "sonner";
import { clearSavedData } from "./data-cache";

async function leaveTo(callbackUrl: string) {
  try {
    await signOut({ callbackUrl });
    clearSavedData();
  } catch {
    toast.error("You are still signed in. Check your connection and try again.");
  }
}

export const logOut = () => leaveTo("/");

/**
 * Signs out, then opens the sign-in dialog on `path`, where the provider asks
 * which account to use (see providers/sign-in.tsx). The signing out has to come
 * first: next-auth would link the second account to the one still signed in.
 */
export const switchAccount = (path = "/") => leaveTo(`${path}?signin=switch`);
