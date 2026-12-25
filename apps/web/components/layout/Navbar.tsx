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
    <header className="sticky top-0 z-40 border-b border-border/70 bg-[color-mix(in_oklab,var(--page)_82%,transparent)] backdrop-blur-md">
      <nav className="mx-auto flex h-14 w-full max-w-5xl items-center gap-1 px-4 sm:px-6" aria-label="Main">
        <Link
          href="/"
          className="mr-1 flex shrink-0 items-center gap-2 sm:mr-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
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
              className="whitespace-nowrap rounded-md px-2 py-1.5 text-sm sm:px-2.5 text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 aria-[current=page]:font-medium aria-[current=page]:text-foreground"
            >
              {link.label}
            </Link>
          ))}

        <div className="ml-auto flex items-center gap-1.5">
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
