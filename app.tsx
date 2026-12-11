import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  definePluginApp,
  experimental_showErrorToast,
  experimental_usePluginId,
  useRpc,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { SettingsList, SettingsListItem, SettingsSection } from "@/components/ui/settings-section";
import { Switch } from "@/components/ui/switch";
import { MOTION_KEYS, motionCss, SETTINGS, type MotionKey, type MotionSettings } from "./motion";
import type { rpcContract } from "./server";

function useMotionSettings(): MotionSettings | undefined {
  const { values } = useSettings();
  if (!values) return undefined;
  // A missing value means the declared default, which is on.
  return Object.fromEntries(MOTION_KEYS.map((key) => [key, values[key] !== false])) as MotionSettings;
}

// One <style> per bb window. The app overlay, not a content script, because
// only a React slot can read the plugin's settings and follow their changes.
function MotionStyle() {
  const settings = useMotionSettings();
  // Until settings load, add nothing: bb's own motion is the safe default.
  const css = settings ? motionCss(settings) : "";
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

function MotionSwitches() {
  const settings = useMotionSettings();
  const rpc = useRpc<typeof rpcContract>();
  // The saved value comes back through useSettings a round trip later; the
  // switch shows the click at once and drops this once the two agree.
  const [pending, setPending] = useState<Partial<MotionSettings>>({});
  useEffect(() => {
    if (!settings) return;
    setPending((current) => {
      const left = Object.entries(current).filter(([key, value]) => settings[key as MotionKey] !== value);
      return left.length === Object.keys(current).length ? current : Object.fromEntries(left);
    });
  }, [settings?.hover, settings?.menus, settings?.pages]);
  if (!settings) return null;
  const save = (key: MotionKey, value: boolean) => {
    setPending((current) => ({ ...current, [key]: value }));
    rpc.call("set", { key, value }).catch((error: unknown) => {
      setPending(({ [key]: _, ...rest }) => rest);
      experimental_showErrorToast({ error, fallbackMessage: "Couldn't save Motion" });
    });
  };
  return (
    <SettingsList>
      {MOTION_KEYS.map((key) => (
        <SettingsListItem
          key={key}
          title={SETTINGS[key].label}
          description={SETTINGS[key].description}
          control={
            <Switch
              checked={pending[key] ?? settings[key]}
              aria-label={SETTINGS[key].label}
              onCheckedChange={(value) => save(key, value)}
            />
          }
        />
      ))}
    </SettingsList>
  );
}

// bb has no slot on its Appearance page, so this overlay adds a Motion section
// after bb's Appearance section and after any plugin sections already there
// (Fonts puts itself straight after Appearance). Walking past every plugin
// host, not only Fonts, keeps two plugins from swapping places forever. If bb
// renames the anchor or the route, nothing is drawn and the plugin's own
// settings page still has the switches.
const APPEARANCE_PATH = "/settings/appearance";
const APPEARANCE_ANCHOR = 'section[data-settings-anchor="Appearance"]';

function placeAfter(anchor: Element, host: Element | null): Element {
  let target = anchor;
  for (
    let next = anchor.nextElementSibling;
    next && next !== host && next.matches("[data-bb-plugin-root], [data-plugin-section]");
    next = next.nextElementSibling
  )
    target = next;
  return target;
}

function AppearanceMotion() {
  const pluginId = experimental_usePluginId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let current: HTMLElement | null = null;
    let frame = 0;
    const sync = () => {
      frame = 0;
      const anchor = location.pathname.endsWith(APPEARANCE_PATH)
        ? document.querySelector(APPEARANCE_ANCHOR)
        : null;
      if (!anchor) {
        current?.remove();
        current = null;
        setHost(null);
        return;
      }
      const target = placeAfter(anchor, current);
      if (current?.isConnected && current.previousElementSibling === target) return;
      if (!current) {
        current = document.createElement("div");
        // Plugin styles only apply inside an element marked with the plugin's id.
        current.dataset.bbPluginRoot = "";
        current.dataset.bbPlugin = pluginId;
        current.dataset.pluginSection = "motion";
      }
      // Moving the same node keeps the portal and its switches mounted.
      target.after(current);
      setHost(current);
    };
    // bb swaps pages without telling plugins; DOM changes are the only signal.
    const observer = new MutationObserver(() => {
      frame ||= requestAnimationFrame(sync);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    sync();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      current?.remove();
    };
  }, [pluginId]);
  if (!host) return null;
  return createPortal(
    <SettingsSection title="Motion" bodyClassName="rounded-none border-0 bg-transparent p-0">
      <MotionSwitches />
    </SettingsSection>,
    host,
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: "motion-style", component: MotionStyle });
  app.slots.experimental_appOverlay({ id: "appearance-motion", component: AppearanceMotion });
});
