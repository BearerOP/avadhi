"use client";

import { useTheme } from "next-themes";
import { Toaster } from "sonner";

/** Toasts in the site's own surface and theme, above the phone's tab bar. */
export default function Toasts() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      position="bottom-center"
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      mobileOffset={{ bottom: "calc(5rem + env(safe-area-inset-bottom))" }}
      style={{ fontFamily: "inherit", "--normal-bg": "var(--surface)", "--normal-border": "var(--border)", "--normal-text": "var(--foreground)" } as React.CSSProperties}
      toastOptions={{ classNames: { title: "[overflow-wrap:anywhere]" } }}
    />
  );
}
