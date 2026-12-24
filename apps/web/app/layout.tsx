import type { Metadata } from "next";
import './globals.css'
import { Poppins } from "next/font/google";
import NextTopLoader from "nextjs-toploader";
import { Toaster } from "sonner";
import React from "react";
import { AuthProvider } from "../contexts/AuthContext";
import { ThemeProvider } from "../providers/themeProvider";
import Navbar from "../components/core-ui/Navbar";
import Footer from "../components/core-ui/Footer";


export const metadata: Metadata = {
  metadataBase: new URL("https://avadhi.bearerop.in"),
  title: "Avadhi",
  description: "Get your website status in real-time and get notified when they are down.",
  icons: [
    {
      rel: 'icon',
      type: 'image/x-icon',
      url: '/favicon.ico',
      media: '(prefers-color-scheme: light)',
    },
  ],
  openGraph: {
    type: "website",
    siteName: "Avadhi",
    url: "/",
    title: "Avadhi",
    description: "Get your website status in real-time and get notified when they are down.",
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
    description: "Get your website status in real-time and get notified when they are down.",
    images: [
      {
        url: "/og.jpg",
        alt: "Avadhi: monitor website uptime and performance",
      },
    ],
  },
};

const fontSans = Poppins({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-poppins",
  weight: ["100", "200", "300", "400", "500", "600", "700", "800", "900"],
});

export default function RootLayout({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${fontSans.className} min-h-screen bg-neutral-50 dark:bg-neutral-950 overflow-x-hidden antialiased `}
      >
        <AuthProvider>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
            <NextTopLoader color="#85ffc7" height={2} />
            <Navbar />
            {children}
            <Footer />
            <Toaster richColors position="bottom-center" />
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}