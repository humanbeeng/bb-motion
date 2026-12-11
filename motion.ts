// One definition for the plugin page bb draws, the CLI, and the switches on
// Settings → Appearance, so they can never disagree.
export const SETTINGS = {
  hover: {
    type: "boolean",
    label: "Soft hover",
    description: "Rows and buttons fade into their hover colour instead of snapping to it.",
    default: true,
  },
  menus: {
    type: "boolean",
    label: "Gentle menus",
    description: "Menus, popovers and tooltips open from their button with less zoom and travel.",
    default: true,
  },
  pages: {
    type: "boolean",
    label: "Fade in pages",
    description: "A thread or page fades in when you open it.",
    default: true,
  },
  typing: {
    type: "boolean",
    label: "Smooth typing",
    description: "The text cursor glides to its new place as you type or move it, instead of jumping.",
    default: true,
  },
} as const;

export type MotionKey = keyof typeof SETTINGS;
export const MOTION_KEYS = Object.keys(SETTINGS) as [MotionKey, ...MotionKey[]];
export type MotionSettings = Record<MotionKey, boolean>;

// Fast at the start so nothing reads as slower, soft at the end.
const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

// Each selector is something bb's own code or tests depend on (data and aria
// attributes, Radix's popper wrapper, bb's theme classes, the Tailwind class
// behind bb's control hover), so a bb update that renames one leaves that
// element with bb's own motion, never a broken layout. Only colour, opacity
// and transform ever animate.
const HOVER = `
/* bb fades a control's hover colour out but snaps it in. A click that opens,
   checks or presses the control still shows at once. */
.hover\\:duration-0:hover:not([data-state="open"], [data-state="checked"], [aria-pressed="true"]) {
  transition-duration: 100ms;
}

/* bb gives list rows no transition at all. A row that becomes selected drops
   out of this rule, so a click shows its highlight at once. The second line
   is the Settings sidebar and bb's other section sidebars. */
.bb-sidebar-hover-actions-row:not(.bb-sidebar-selected-row),
section[data-testid$="-sidebar-body"] a[href]:not([aria-current="page"]) {
  transition-property: color, background-color, border-color;
  transition-duration: 120ms;
  transition-timing-function: ease-out;
}

/* A row's action buttons fade in; they take clicks from the first frame.
   Hiding stays instant because bb swaps the row's status glyph back in at
   once, under the same spot. */
.bb-sidebar-hover-actions-row:is(:hover, :has(:focus-visible)) .bb-sidebar-hover-actions {
  transition-duration: 120ms;
}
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
  animation-timing-function: ${EASE_OUT};
  --tw-enter-scale: 0.98;
}
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="bottom"] { --tw-enter-translate-y: -4px; }
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="top"] { --tw-enter-translate-y: 4px; }
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="left"] { --tw-enter-translate-x: 4px; }
[data-radix-popper-content-wrapper] > [data-state$="open"][data-side="right"] { --tw-enter-translate-x: -4px; }
`;

// bb mounts a new scroll viewport for each thread and page it opens, and keeps
// it while the thread streams, so this plays once per open. Starting part-way
// visible keeps a cold load from dipping to blank after bb's loading skeleton.
const PAGES = `
@keyframes bb-motion-page-in { from { opacity: 0.4; } }
[data-page-scroll-viewport] { animation: bb-motion-page-in 150ms ${EASE_OUT}; }
`;

// caret.ts marks the focused field while its drawn caret stands in for this one.
const TYPING = `
[data-bb-motion-caret] { caret-color: transparent !important; }
`;

export function motionCss(settings: MotionSettings): string {
  const parts = [
    settings.hover && HOVER,
    settings.menus && MENUS,
    settings.pages && PAGES,
    settings.typing && TYPING,
  ].filter(Boolean);
  if (parts.length === 0) return "";
  return `@media (prefers-reduced-motion: no-preference) {\n${parts.join("")}}\n`;
}
