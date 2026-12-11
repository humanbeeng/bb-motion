import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default async function plugin(bb: BbPluginApi) {
  bb.settings.define({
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
  });
}
