"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { inputClass } from "./styles";
import { usePopover } from "./use-popover";

export interface Option<T extends string> {
  value: T;
  label: string;
  /** One line under the label, for a choice that needs explaining. */
  hint?: string;
}

interface Props<T extends string> {
  id?: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  className?: string;
  disabled?: boolean;
  /** For a small field in a toolbar: the list may be wider than the field. */
  compact?: boolean;
  "aria-label"?: string;
}

/** A select whose list grows out of its own field. */
export function Select<T extends string>({ id, value, options, onChange, className = "", disabled, compact = false, "aria-label": label }: Props<T>) {
  const { triggerProps, listProps, done } = usePopover<HTMLButtonElement>({ fit: !compact && !options.some((option) => option.hint) });
  const current = options.find((option) => option.value === value);

  return (
    <>
      <button
        {...triggerProps}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-label={label ? `${label}: ${current?.label ?? "none"}` : undefined}
        className={`${inputClass} flex items-center justify-between gap-2 text-left disabled:opacity-50 ${className}`}
      >
        <span className="min-w-0 truncate">{current?.label ?? ""}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <div {...listProps} role="listbox" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            data-item
            type="button"
            role="option"
            aria-selected={option.value === value}
            onClick={() => {
              onChange(option.value);
              done();
            }}
            className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.08]"
          >
            <span className="min-w-0 flex-1">
              <span className={`block truncate ${compact ? "min-w-28 max-w-64" : ""}`}>{option.label}</span>
              {option.hint && <span className="block max-w-64 text-xs text-muted-foreground">{option.hint}</span>}
            </span>
            <Check className={`size-4 shrink-0 text-brand ${option.value === value ? "" : "invisible"}`} aria-hidden="true" />
          </button>
        ))}
      </div>
    </>
  );
}
