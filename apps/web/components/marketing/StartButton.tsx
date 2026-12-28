"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronRight } from "lucide-react";
import { useSignIn } from "../../providers/sign-in";
import { button } from "../ui/styles";

/** The one thing to do next: sign in, or open the dashboard for someone who already has. */
export default function StartButton() {
  const { status } = useSession();
  const { openSignIn } = useSignIn();
  const look = `${button.primary} h-11 px-6 text-[15px]`;
  return status === "authenticated" ? (
    <Link href="/dashboard" className={look}>
      Open dashboard
      <ChevronRight />
    </Link>
  ) : (
    <button type="button" onClick={() => openSignIn()} className={look}>
      Start monitoring
      <ChevronRight />
    </button>
  );
}
