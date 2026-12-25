"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { createStretchyFooter } from "./stretchy-footer-engine";

// Avadhi's teal, from the lightest tint at the top of each column to the deep floor.
const TEAL = ["#f0fdfa", "#ccfbf1", "#99f6e4", "#5eead4", "#2dd4bf", "#14b8a6", "#0d9488", "#0f766e", "#134e4a"];
const MAX_STRETCH = 240;
const noopSubscribe = () => () => {};

/**
 * Pull past the end of the page and columns of teal stretch up from the floor
 * while the page (the element marked data-stretchy-page) lifts with them, then
 * spring back. The engine honours reduced motion.
 */
export default function StretchyFooter() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onClient = useSyncExternalStore(noopSubscribe, () => true, () => false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const instance = createStretchyFooter(
      { canvas, scroller: window, content: "[data-stretchy-page]" },
      { maxStretch: MAX_STRETCH, colors: TEAL },
    );
    return () => instance?.destroy();
  }, [onClient]);

  if (!onClient) return null;
  // On <body>, so it stays fixed to the window while the page itself is moved.
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 overflow-hidden"
      style={{ height: MAX_STRETCH }}
    >
      <canvas ref={canvasRef} className="invisible absolute" />
    </div>,
    document.body,
  );
}
