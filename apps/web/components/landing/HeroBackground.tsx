"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";

// WebGL, so it is loaded in the browser only and after the text has painted.
const GradientASCII = dynamic(() => import("../backgrounds/GradientASCII"), { ssr: false });

// Avadhi's teal, from the logo's gradient: deep to bright for dark pages, and
// the same hues kept light for light pages.
const DARK = ["#042f2e", "#0f766e", "#14b8a6", "#99f6e4"];
const LIGHT = ["#0f766e", "#14b8a6", "#5eead4", "#99f6e4"];

const noop = () => () => {};

export default function HeroBackground() {
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  const light = resolvedTheme !== "dark";

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
    >
      <GradientASCII
        // A new theme is a new drawing; the fade-in covers the swap.
        key={light ? "light" : "dark"}
        colors={light ? LIGHT : DARK}
        lightMode={light}
        shape="horizon"
        cellSize={16}
        glyphOpacity={light ? 0.6 : 0.8}
        gradientOpacity={light ? 0.5 : 0.75}
        glow={0.15}
        flicker={0.12}
        speed={0.6}
        grain={0.04}
        className="size-full"
      />
      {/* The copy sits on the left; the page colour is laid under it so the
          glyphs never run through the words. */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--page)_0%,color-mix(in_oklab,var(--page)_82%,transparent)_38%,transparent_72%)] max-sm:bg-[color-mix(in_oklab,var(--page)_72%,transparent)]" />
    </div>
  );
}
