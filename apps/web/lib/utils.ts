import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

/** An open dialog or list, which keeps the keyboard to itself. */
export const OVERLAY = "dialog[open], [popover]:popover-open"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}