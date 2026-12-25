import { Geist_Mono, Poppins } from "next/font/google";

export const fontSans = Poppins({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-poppins",
  weight: ["400", "500", "600", "700"],
});

// Figures (uptime, response times, code) are set in a mono face so columns of
// numbers line up and do not shift as they update.
export const fontMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-mono",
});

export const fontClasses = `${fontSans.variable} ${fontMono.variable} font-sans antialiased`;
