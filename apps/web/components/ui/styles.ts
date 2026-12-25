// Plain class strings, usable from server and client components alike.

// One look for every button in the product, so they never drift apart.
//
// Buttons are tactile: a lit top edge, a darker lip underneath, and a press
// that pushes the face down onto the lip. The lip is a shadow, so pressing
// moves nothing around the button.
const base =
  "relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-sm font-medium outline-none transition-[translate,box-shadow,background-color,color,filter] duration-100 ease-out focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--page)] active:translate-y-[2px] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none [&_svg]:size-4 [&_svg]:shrink-0";

// Each class is written out in full: Tailwind only generates classes it can
// read as whole strings in the source, so they cannot be assembled from parts.
// Per button: top highlight, lip (0 2px 0), soft drop; pressed, the lip is gone.
export const button = {
  primary: `${base} bg-gradient-to-b from-teal-400 to-teal-600 text-white [text-shadow:0_1px_0_rgb(0_0_0/0.18)] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_2px_0_#0f766e,0_5px_10px_-2px_rgb(13_148_136/0.45)] hover:brightness-[1.06] active:brightness-[0.97] active:shadow-[inset_0_1px_3px_rgb(0_0_0/0.25),0_0_0_#0f766e,0_1px_2px_-1px_rgb(13_148_136/0.45)] dark:from-teal-300 dark:to-teal-500 dark:text-teal-950 dark:[text-shadow:0_1px_0_rgb(255_255_255/0.25)]`,
  secondary: `${base} bg-gradient-to-b from-white to-neutral-100 text-foreground ring-1 ring-inset ring-black/[0.08] shadow-[inset_0_1px_0_rgb(255_255_255/0.9),0_2px_0_#d4d4d4,0_5px_10px_-2px_rgb(0_0_0/0.12)] hover:brightness-[1.03] active:shadow-[inset_0_1px_3px_rgb(0_0_0/0.12),0_0_0_#d4d4d4] dark:from-neutral-700 dark:to-neutral-800 dark:ring-white/10 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_2px_0_#171717,0_5px_10px_-2px_rgb(0_0_0/0.6)] dark:hover:brightness-110 dark:active:shadow-[inset_0_1px_3px_rgb(0_0_0/0.5),0_0_0_#171717]`,
  ghost: `${base} text-muted-foreground hover:bg-foreground/5 hover:text-foreground active:translate-y-px`,
  danger: `${base} bg-gradient-to-b from-red-500 to-red-600 text-white [text-shadow:0_1px_0_rgb(0_0_0/0.2)] shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_2px_0_#991b1b,0_5px_10px_-2px_rgb(220_38_38/0.4)] hover:brightness-[1.06] active:shadow-[inset_0_1px_3px_rgb(0_0_0/0.25),0_0_0_#991b1b]`,
};

// Added to a button in a bar or beside a heading. It has to win over the size
// every button starts with; a phone keeps the taller one for the thumb.
export const small = "h-8! px-3! max-md:h-9!";

export const inputClass =
  "h-10 w-full rounded-lg border border-border bg-transparent px-3 text-sm text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 focus:border-brand focus:ring-2 focus:ring-brand/20 aria-[invalid=true]:border-red-500 aria-[invalid=true]:ring-red-500/20";
