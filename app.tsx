import { useEffect } from "react";
import { definePluginApp, useSettings } from "@get-bb/plugin-sdk/app";
import { motionCss } from "./motion";

// One <style> per bb window. The app overlay, not a content script, because
// only a React slot can read the plugin's settings and follow their changes.
function MotionStyle() {
  const { values } = useSettings();
  // Until settings load, add nothing: bb's own motion is the safe default.
  const css = values
    ? motionCss({
        hover: values.hover !== false,
        menus: values.menus !== false,
        pages: values.pages !== false,
      })
    : "";
  useEffect(() => {
    if (!css) return;
    const style = document.createElement("style");
    style.dataset.bbPlugin = "motion";
    style.textContent = css;
    document.head.append(style);
    return () => style.remove();
  }, [css]);
  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: "motion-style", component: MotionStyle });
});
