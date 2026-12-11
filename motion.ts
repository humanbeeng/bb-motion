export type MotionSettings = {
  hover: boolean;
  menus: boolean;
  pages: boolean;
};

// Every selector is a hook bb itself relies on (a data attribute, an aria
// state, Radix's popper wrapper, or a bb-prefixed class from bb's theme), so a
// bb update that renames one leaves that element with bb's own motion, never
// a broken layout. Only colour, opacity and transform ever animate.
const HOVER = `
/* bb fades a control's hover colour out but snaps it in. */
.hover\\:duration-0:hover { transition-duration: 100ms; }

/* bb gives list rows no transition at all. A row that becomes selected drops
   out of this rule, so a click shows its highlight at once. */
.bb-sidebar-hover-actions-row:not(.bb-sidebar-selected-row),
[data-testid="settings-sidebar-body"] a[href]:not([aria-current="page"]) {
  transition-property: color, background-color, border-color;
  transition-duration: 120ms;
  transition-timing-function: ease-out;
}

/* A row's action buttons; bb only shows them on hover. They take clicks as
   soon as they start to appear. */
.bb-sidebar-hover-actions { transition-duration: 120ms; }
`;

const MENUS = `
/* Grow from the trigger rather than the menu's centre. */
[data-radix-popper-content-wrapper] > * {
  transform-origin: var(--radix-popper-transform-origin);
}

/* bb's own entrance (fade, zoom from 95%, 8px slide) in an ease-out curve,
   with half the travel and less zoom. Closing keeps bb's timing. */
[data-radix-popper-content-wrapper] > [data-state$="open"] {
  animation-duration: 180ms;
  animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  --tw-enter-scale: 0.98;
}
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="bottom"] { --tw-enter-translate-y: -4px; }
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="top"] { --tw-enter-translate-y: 4px; }
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="left"] { --tw-enter-translate-x: 4px; }
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="right"] { --tw-enter-translate-x: -4px; }
`;

// bb mounts a new scroll viewport for each page and thread it opens, and keeps
// it while the thread streams, so this plays once per open.
const PAGES = `
@keyframes bb-motion-page-in { from { opacity: 0; } }
[data-page-scroll-viewport] { animation: bb-motion-page-in 150ms ease-out; }
`;

export function motionCss(settings: MotionSettings): string {
  const parts = [
    settings.hover && HOVER,
    settings.menus && MENUS,
    settings.pages && PAGES,
  ].filter(Boolean);
  if (parts.length === 0) return "";
  return `@media (prefers-reduced-motion: no-preference) {\n${parts.join("")}}\n`;
}
