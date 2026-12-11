import assert from "node:assert/strict";
import test from "node:test";
import { motionCss } from "./motion.ts";

const ALL_OFF = { hover: false, menus: false, pages: false, typing: false };

test("adds no style at all when every group is off", () => {
  assert.equal(motionCss(ALL_OFF), "");
});

test("each toggle turns on only its own group", () => {
  const marks = {
    hover: ".bb-sidebar-hover-actions-row",
    menus: "[data-radix-popper-content-wrapper]",
    pages: "[data-page-scroll-viewport]",
  } as const;
  for (const group of Object.keys(marks) as (keyof typeof marks)[]) {
    const css = motionCss({ ...ALL_OFF, [group]: true });
    for (const [other, selector] of Object.entries(marks))
      assert.equal(css.includes(selector), other === group, `${group} on, ${other} selector`);
  }
});

test("smooth typing adds no style here", () => {
  assert.equal(motionCss({ ...ALL_OFF, typing: true }), "");
});

test("everything sits behind the reduced-motion query", () => {
  const css = motionCss({ hover: true, menus: true, pages: true, typing: true });
  assert.ok(css.startsWith("@media (prefers-reduced-motion: no-preference) {"));
  assert.ok(css.trimEnd().endsWith("}"));
});
