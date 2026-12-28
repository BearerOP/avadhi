"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import Avatar from "../ui/Avatar";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";
import UserMenu from "./UserMenu";
import { inApp } from "./nav-links";
import { SITE_PAGES } from "../../lib/site-pages";
import { useSignIn } from "../../providers/sign-in";
import { button } from "../ui/styles";

export default function Navbar() {
  const { data: session, status } = useSession();
  const { openSignIn } = useSignIn();
  const pathname = usePathname();

  const signedIn = status === "authenticated";

  // An organization's pages have a sidebar instead.
  if (inApp(pathname)) return null;

  // A floating glass bar. The header keeps its old height (3.5rem and 1px) and lets clicks
  // through around the bar, so pages scroll under it and the landing hero can sit behind it.
  return (
    <header className="pointer-events-none sticky top-0 z-40 mx-auto h-[calc(3.5rem+1px)] w-full max-w-5xl px-2 pt-2 sm:px-3">
      <nav
        className="pointer-events-auto flex h-12 w-full items-center gap-1 rounded-2xl border border-border/70 bg-[color-mix(in_oklab,var(--page)_72%,transparent)] px-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.06),0_12px_28px_-14px_rgb(0_0_0/0.3)] backdrop-blur-xl backdrop-saturate-150 sm:px-3"
        aria-label="Main"
      >
        <Link
          href="/"
          aria-label="Avadhi"
          className="flex shrink-0 items-center gap-2 rounded-md px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:px-3"
        >
          <Logo className="size-6" />
          <span className="text-[15px] font-semibold tracking-tight text-foreground">Avadhi</span>
        </Link>

        {/* A phone has no room for these in the bar: there they are in the footer. */}
        <div className="hidden items-center md:flex">
          {SITE_PAGES.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              aria-current={pathname === page.href ? "page" : undefined}
              className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 aria-[current=page]:text-foreground"
            >
              {page.label}
            </Link>
          ))}
        </div>

        {signedIn && (
          <Link
            href="/dashboard"
            className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            Dashboard
          </Link>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1.5 pr-0.5">
          <ThemeToggle />
          {/* The slot keeps its width while the session is checked, so the
              toggle beside it does not jump when the answer arrives. */}
          <div className="flex h-8 min-w-8 items-center justify-end">
            {signedIn ? (
              <UserMenu
                name={session.user?.name}
                email={session.user?.email}
                className="relative rounded-full outline-none ring-offset-2 ring-offset-[var(--page)] transition-[scale,box-shadow] duration-150 after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-brand/60 active:scale-95"
              >
                <Avatar name={session.user?.name} email={session.user?.email} image={session.user?.image} />
              </UserMenu>
            ) : status === "unauthenticated" ? (
              <button type="button" onClick={() => openSignIn()} className={`${button.primary} h-8 px-3.5`}>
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
