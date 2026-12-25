# Rehearsal: the landing bento

Five tiles built with the stageshow kit (`components/stageshow/kit`, copied with its `LICENSE` and `NOTICE.md`). The look is `look.css`; the grid and scenes are `bento.css` and `Bento.tsx`.

## Started from

`examples/bento` (hero and strip, one Stage per tile measured to its slot, copy as page text) and `examples/device-pair` for the lock-screen phone. Changed: Avadhi's tokens, its own day-bar colours and logo, its real alert subject line, and each Stage is measured in height as well as width.

## The tiles

| Tile | Kind | Plays | Poster |
|---|---|---|---|
| A live dashboard (2 × 1) | Hero UI, the only window | Loop, about 16s: a check lands on Website, API fails (HTTP 503, summary turns), Dashboard is checked, API recovers, a last round of checks returns the first figures | API down |
| Alerts by email | Object (phone) | Once: the alert notification drops in under the clock | Notification shown |
| Checked every five minutes | Component (log) | Once: the 12:15 check lands on top and carries the older lines down | New line in place |
| Incidents, timed | Component (card) | Once: the clock runs from 01:02 to 14:07, then Ongoing turns Resolved | Resolved, 14:07 |
| Ninety days, in public | Stat | Once: the daily bars fill in from the oldest | Bars filled |

The hero is the only loop. Nothing in it rewinds: every change follows a check, and the last three checks bring back the opening figures.

## Filmed

`scripts/film.mjs --gate`, each tile alone, on a production build (`next start`) at a temporary route that rendered only the grid, at 1440 and at 390, light. All ten runs ended `rehearsal passed`.

Stills looked at on the real landing page at 1440 and 390, light and dark; reduced motion at both widths (posters, nothing moves); no horizontal overflow and no console errors.

## Not clean, and why

- Every run reports coverage as `inconclusive`: headless Chrome left 1 to 23 gaps over 27ms between frames (largest 82ms), and motion in those gaps was not judged.
- The hero reports `settle snap: span.ss-count__strip ... shifted 125.0px`. That is the kit's `Count` putting a digit strip back to its middle decade after a roll; the same digit shows before and after.
- The checker used for these runs was changed in one place. Next bundles the kit's CSS into the page's stylesheet, so `kit override` could not tell the kit's rules from ours by URL and flagged the kit's own phone rules. The local copy skips rules inside `@layer stageshow` instead. The unpatched script fails on those six lines.
- The kit's `.ts` and `.tsx` files carry a `// @ts-nocheck` first line, the only change to them: this project's `noUncheckedIndexedAccess` rejects them otherwise.

## Not checked

- A real phone or touch; Safari and Firefox.
- The dark theme through the film gate (looked at as stills only).
- The two-column layout between 600 and 900 wide beyond a resize by eye.
- Live frame pacing on a slow device.
