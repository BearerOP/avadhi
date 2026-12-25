"use client";

import { useId } from "react";
import { motion } from "framer-motion";
import { button, inputClass } from "./styles";

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string | null;
  prefix?: string;
}

export function Field({ label, hint, error, prefix, className = "", ...input }: FieldProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </label>
      {prefix ? (
        <div
          aria-invalid={Boolean(error)}
          className="flex h-10 items-center rounded-lg border border-border transition-[border-color,box-shadow] duration-150 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20 aria-[invalid=true]:border-red-500"
        >
          <span className="shrink-0 select-none pl-3 font-mono text-[13px] text-muted-foreground">{prefix}</span>
          <input
            id={id}
            aria-invalid={Boolean(error)}
            aria-describedby={`${id}-note`}
            data-autofocus={input.autoFocus || undefined}
            className="h-full min-w-0 flex-1 bg-transparent pr-3 font-mono text-[13px] text-foreground outline-none"
            {...input}
          />
        </div>
      ) : (
        <input
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-note`}
          data-autofocus={input.autoFocus || undefined}
          className={inputClass}
          {...input}
        />
      )}
      {/* The note's line is always there, so an error does not push the form. */}
      <p
        id={`${id}-note`}
        className={`mt-1.5 min-h-4 text-xs ${error ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}
      >
        {error || hint || ""}
      </p>
    </div>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}

/**
 * The selected fill lives inside the selected item and moves by shared layout,
 * so it is sized by CSS and can never be stale after a resize or font load.
 */
export function Segmented<T extends string>({ value, options, onChange, label }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-foreground/[0.06] p-0.5">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`relative h-7 rounded-full px-3 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand/50 ${
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {selected && (
              <motion.span
                layoutId={`segmented-${id}`}
                transition={{ type: "spring", duration: 0.3, bounce: 0.12 }}
                className="absolute inset-0 rounded-full bg-surface shadow-sm ring-1 ring-black/5 dark:ring-white/10"
              />
            )}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  return (
    <button
      type="button"
      className={`${button.secondary} h-8 px-3 text-[13px]`}
      onClick={async (event) => {
        const target = event.currentTarget;
        try {
          await navigator.clipboard.writeText(text);
          target.dataset.copied = "true";
          setTimeout(() => delete target.dataset.copied, 1400);
        } catch {
          // Clipboard blocked: the text is on screen and can be selected.
        }
      }}
    >
      {/* Both labels share one grid cell, so the button keeps its width. */}
      <span className="grid">
        <span className="col-start-1 row-start-1 transition-opacity duration-150 [[data-copied]_&]:opacity-0">{label}</span>
        <span className="col-start-1 row-start-1 opacity-0 transition-opacity duration-150 [[data-copied]_&]:opacity-100">
          Copied
        </span>
      </span>
    </button>
  );
}

/** A button's label and its "working" form in one cell, so the button keeps its width. */
export function BusyLabel({ busy, children, working }: { busy: boolean; children: React.ReactNode; working: string }) {
  return (
    <span className="grid place-items-center">
      <span className={`col-start-1 row-start-1 inline-flex items-center gap-1.5 ${busy ? "invisible" : ""}`}>{children}</span>
      <span className={`col-start-1 row-start-1 ${busy ? "" : "invisible"}`}>{working}</span>
    </span>
  );
}
