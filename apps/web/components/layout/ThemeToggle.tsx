"use client";

import { useRef } from "react";
import { flushSync } from "react-dom";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/**
 * Switches between light and dark. The new theme grows as a circle out of
 * this button (the animation itself is in globals.css).
 *
 * Two things keep the switch clean:
 * - the theme is applied synchronously inside the transition, so the browser
 *   photographs the old page, then the finished new one, and never a mix;
 * - it reads the theme actually on screen (resolvedTheme), so the first click
 *   always changes something, also when the setting is still "system".
 */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const button = useRef<HTMLButtonElement>(null);

  const toggle = () => {
    const next = resolvedTheme === "dark" ? "light" : "dark";
    const root = document.documentElement;

    const apply = () => {
      flushSync(() => setTheme(next));
      // next-themes sets these too, a moment later; doing it here guarantees
      // the page is already in its new colours when the browser looks.
      root.classList.remove("light", "dark");
      root.classList.add(next);
      root.style.colorScheme = next;
    };

    const rect = button.current?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : 0;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty("--theme-x", `${x}px`);
    root.style.setProperty("--theme-y", `${y}px`);
    root.style.setProperty("--theme-r", `${Math.ceil(radius)}px`);

    // Colours change in one step; nothing fades on its own underneath.
    root.classList.add("theme-switching");
    const done = () => root.classList.remove("theme-switching");

    const start = (document as ViewTransitionDocument).startViewTransition;
    if (!start) {
      apply();
      requestAnimationFrame(() => requestAnimationFrame(done));
      return;
    }
    start.call(document, apply).finished.finally(done);
  };

  return (
    <button
      ref={button}
      type="button"
      onClick={toggle}
      aria-label="Switch between light and dark theme"
      className={`relative grid size-9 place-items-center rounded-full text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-95 ${className}`}
    >
      {/* Both icons are always rendered and the theme class picks one, so the
          server and the browser agree before any script has run. */}
      <Sun className="col-start-1 row-start-1 size-[18px] scale-[0.25] opacity-0 blur-[4px] transition-[scale,opacity,filter] duration-200 ease-out dark:scale-100 dark:opacity-100 dark:blur-none" />
      <Moon className="col-start-1 row-start-1 size-[18px] transition-[scale,opacity,filter] duration-200 ease-out dark:scale-[0.25] dark:opacity-0 dark:blur-[4px]" />
    </button>
  );
}
