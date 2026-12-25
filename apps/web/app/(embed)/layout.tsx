import "../globals.css";
import React from "react";
import { fontClasses } from "../../lib/fonts";

// The widget is shown inside other people's pages. ?theme=light or dark fixes
// its colours; without it, it follows the visitor's system setting. This runs
// before first paint, so the widget never flashes the wrong theme. It does not
// set color-scheme: a frame whose scheme differs from its host page is given
// an opaque backdrop by the browser, which would square off the card's corners.
const themeScript = `(function(){try{var t=new URLSearchParams(location.search).get("theme");var m=matchMedia("(prefers-color-scheme: dark)");var set=function(){var d=t==="dark"||(t!=="light"&&m.matches);document.documentElement.classList.toggle("dark",d)};set();if(t!=="dark"&&t!=="light")m.addEventListener("change",set)}catch(e){}})()`;

export default function EmbedLayout({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      {/* Transparent, so the host page's own background shows around the card. */}
      <body className={`${fontClasses} text-foreground`} style={{ background: "transparent" }}>
        {children}
      </body>
    </html>
  );
}
