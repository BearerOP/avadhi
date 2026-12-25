"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";
import UserMenu from "./UserMenu";
import { NAV } from "./nav-links";
import OrgSwitcher from "../org/OrgSwitcher";
import { useSignIn } from "../../providers/sign-in";
import { button } from "../ui/styles";

export default function Navbar() {
  const { data: session, status } = useSession();
  const { openSignIn } = useSignIn();
  const pathname = usePathname();

  // Inside an organization the bar carries its name and pages.
  const base = pathname.match(/^\/o\/[^/]+/)?.[0] ?? null;
  const rest = base ? pathname.slice(base.length) : "";
  const signedIn = status === "authenticated";
  const links = NAV.map((link) => ({ ...link, href: `${base}${link.path}`, current: link.owns(rest) }));

  return (
    <>
      {/* A floating glass bar. The header keeps its old height (3.5rem and 1px) and lets clicks
          through around the bar, so pages scroll under it and the landing hero can sit behind it. */}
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
            {!base && <span className="text-[15px] font-semibold tracking-tight text-foreground">Avadhi</span>}
          </Link>

          {signedIn && base && (
            <>
              <span className="select-none text-lg font-light text-muted-foreground/40" aria-hidden="true">
                /
              </span>
              <OrgSwitcher />
              <div className="ml-1 hidden items-center gap-1 md:flex">
                {links.map((link) => (
                  <Link
                    key={link.label}
                    href={link.href}
                    aria-current={link.current ? "page" : undefined}
                    className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 aria-[current=page]:bg-foreground/[0.07] aria-[current=page]:font-medium aria-[current=page]:text-foreground"
                  >
                    {link.label}
                  </Link>
                ))}
              </div>
            </>
          )}
          {signedIn && !base && (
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
                <UserMenu name={session.user?.name} email={session.user?.email} image={session.user?.image} />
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

      {/* On a phone the pages sit within thumb's reach instead. */}
      {signedIn && base && (
        <nav
          aria-label="Organization"
          data-tab-bar
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-[color-mix(in_oklab,var(--page)_85%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
        >
          <div className="mx-auto flex h-14 max-w-md">
            {links.map(({ icon: Icon, ...link }) => (
              <Link
                key={link.label}
                href={link.href}
                aria-current={link.current ? "page" : undefined}
                className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 aria-[current=page]:text-brand-strong"
              >
                <Icon className="size-5" strokeWidth={link.current ? 2.25 : 1.75} aria-hidden="true" />
                <span className="truncate">{link.label}</span>
              </Link>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
