import type { Metadata } from "next";
import "../globals.css";
import NextTopLoader from "nextjs-toploader";
import { Toaster } from "sonner";
import React from "react";
import { AuthProvider } from "../../contexts/AuthContext";
import { ThemeProvider } from "../../providers/themeProvider";
import { SignInProvider } from "../../providers/sign-in";
import Navbar from "../../components/layout/Navbar";
import StretchyFooter from "../../components/footer/StretchyFooter";
import Footer from "../../components/layout/Footer";
import { fontClasses } from "../../lib/fonts";

const description = "Uptime monitoring with a status page you can share or embed on your own site.";

export const metadata: Metadata = {
  metadataBase: new URL("https://avadhi.bearerop.in"),
  title: { default: "Avadhi", template: "%s · Avadhi" },
  description,
  icons: [{ rel: "icon", type: "image/x-icon", url: "/favicon.ico" }],
  openGraph: {
    type: "website",
    siteName: "Avadhi",
    url: "/",
    title: "Avadhi",
    description,
    images: [
      {
        url: "/og.jpg",
        width: 1200,
        height: 630,
        type: "image/jpeg",
        alt: "Avadhi: monitor website uptime and performance",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Avadhi",
    description,
    images: [{ url: "/og.jpg", alt: "Avadhi: monitor website uptime and performance" }],
  },
};

export default function SiteLayout({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${fontClasses} flex min-h-dvh flex-col overflow-x-clip text-foreground`}>
        <AuthProvider>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
            <SignInProvider>
              <NextTopLoader color="#14b8a6" height={2} showSpinner={false} />
              <Navbar />
              {/* Everything under the navbar lifts together when the page is pulled past its end. */}
              <div data-stretchy-page className="flex flex-1 flex-col">
                <div className="flex flex-1 flex-col">{children}</div>
                <Footer />
              </div>
              <StretchyFooter />
              <Toaster position="bottom-center" />
            </SignInProvider>
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
