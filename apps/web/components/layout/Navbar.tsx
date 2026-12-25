"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";
import UserMenu from "./UserMenu";
import { useSignIn } from "../../providers/sign-in";
import { button } from "../ui/styles";

const LINKS = [
  { href: "/dashboard", label: "Services" },
  { href: "/dashboard/status", label: "Status page" },
];

export default function Navbar() {
  const { data: session, status } = useSession();
  const { openSignIn } = useSignIn();
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/dashboard"
      ? pathname === "/dashboard" || (pathname.startsWith("/dashboard/") && !pathname.startsWith("/dashboard/status"))
      : pathname.startsWith(href);

  return (
    // A floating glass bar. The header keeps its old height (3.5rem and 1px) and lets clicks
    // through around the bar, so pages scroll under it and the landing hero can sit behind it.
    <header className="pointer-events-none sticky top-0 z-40 mx-auto h-[calc(3.5rem+1px)] w-full max-w-5xl px-2 pt-2 sm:px-3">
      <nav
        className="pointer-events-auto flex h-12 w-full items-center gap-1 rounded-2xl border border-border/70 bg-[color-mix(in_oklab,var(--page)_72%,transparent)] px-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.06),0_12px_28px_-14px_rgb(0_0_0/0.3)] backdrop-blur-xl backdrop-saturate-150 sm:px-3"
        aria-label="Main"
      >
        <Link
          href="/"
          className="mr-1 flex shrink-0 items-center gap-2 px-2 sm:mr-2 sm:px-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
        >
          <Logo className="size-6" />
          <span className="text-[15px] font-semibold tracking-tight text-foreground max-[440px]:sr-only">Avadhi</span>
        </Link>

        {status === "authenticated" &&
          LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              className="whitespace-nowrap rounded-lg px-2 py-1.5 text-sm sm:px-3 text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 aria-[current=page]:bg-foreground/[0.07] aria-[current=page]:font-medium aria-[current=page]:text-foreground"
            >
              {link.label}
            </Link>
          ))}

        <div className="ml-auto flex items-center gap-1.5 pr-0.5">
          <ThemeToggle />
          {/* The slot keeps its width while the session is checked, so the
              toggle beside it does not jump when the answer arrives. */}
          <div className="flex h-8 min-w-8 items-center justify-end">
            {status === "authenticated" ? (
              <UserMenu name={session.user?.name} email={session.user?.email} image={session.user?.image} />
            ) : status === "unauthenticated" ? (
              <button
                type="button"
                onClick={openSignIn}
                className={`${button.primary} h-8 px-3.5`}
              >
                Sign in
              </button>
            ) : (
              <span className="size-8 rounded-full bg-foreground/10" aria-hidden="true" />
            )}
          </div>
        </div>
      </nav>
    </header>
  );
}
