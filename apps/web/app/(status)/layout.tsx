import "../globals.css";
import React from "react";
import { ThemeProvider } from "../../providers/themeProvider";
import { fontClasses } from "../../lib/fonts";

// Public status pages belong to whoever published them, so they carry none of
// Avadhi's own navigation: just the page, and a small credit at the foot.
export default function StatusLayout({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${fontClasses} min-h-dvh text-foreground`}>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
