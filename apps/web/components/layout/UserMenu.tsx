"use client";

import { ArrowLeftRight, LogOut } from "lucide-react";
import { logOut, switchAccount } from "../../lib/sign-out";
import Menu, { type MenuItem } from "../ui/Menu";

interface Props {
  name?: string | null;
  email?: string | null;
  align?: "start" | "end";
  className?: string;
  children: React.ReactNode;
}

/** The two ways out of an account. */
export const accountItems = (): MenuItem[] => [
  { key: "switch-account", label: "Switch account", icon: <ArrowLeftRight />, separated: true, onSelect: () => void switchAccount() },
  { key: "log-out", label: "Log out", icon: <LogOut />, onSelect: () => void logOut() },
];

/** Who is signed in, and the ways out. The button is what it is given. */
export default function UserMenu({ name, email, align = "end", className, children }: Props) {
  return (
    <Menu
      label={`Account: ${name || email || "signed in"}`}
      align={align}
      className={className}
      heading={
        <>
          <p className="truncate text-sm font-medium" title={name ?? undefined}>
            {name || "Signed in"}
          </p>
          {email && (
            <p className="truncate text-xs text-muted-foreground" title={email}>
              {email}
            </p>
          )}
        </>
      }
      items={accountItems()}
    >
      {children}
    </Menu>
  );
}
