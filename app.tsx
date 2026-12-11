import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import { startSmoothCaret } from "./caret";

function useMotionSettings(): MotionSettings | undefined {
  const { values } = useSettings();
  if (!values) return undefined;
  // A missing value means the declared default, which is on.
  return Object.fromEntries(MOTION_KEYS.map((key) => [key, values[key] !== false])) as MotionSettings;
}

// One <style> per bb window for hover, menus and pages; caret.ts owns its
// own. The app overlay, not a content script, because only a React slot can
// read the plugin's settings and follow their changes.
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

type Pending = { value: boolean; settled: boolean };

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, () => matchMedia(REDUCED_MOTION).matches);
}

function SmoothCaret() {
  const typing = useMotionSettings()?.typing === true;
  const reduced = usePrefersReducedMotion();
  const on = typing && !reduced;
  useEffect(() => (on ? startSmoothCaret() : undefined), [on]);
  return null;
}

function MotionSwitches() {
  const { values } = useSettings();
  const settings = useMotionSettings();
  const rpc = useRpc<typeof rpcContract>();
  // The saved value comes back through useSettings a round trip after the
  // save, so the switch shows the click at once from here. An entry goes once
  // the saved values match it, or once the latest save for its key has
  // finished and the values have moved since, so a change made elsewhere
  // (the CLI, the plugin page) always wins.
  const [pending, setPending] = useState<Partial<Record<MotionKey, Pending>>>({});
  const latestCall = useRef<Partial<Record<MotionKey, number>>>({});
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const drop = (keep: (key: MotionKey, entry: Pending) => boolean) =>
    setPending((current) => {
      const left = Object.entries(current).filter(([key, entry]) => keep(key as MotionKey, entry!));
      return left.length === Object.keys(current).length ? current : Object.fromEntries(left);
    });
  useEffect(() => {
    if (settings) drop((key, entry) => !entry.settled && settings[key] !== entry.value);
  }, [values]);
  if (!settings) return null;
  const save = (key: MotionKey, value: boolean) => {
    const call = (latestCall.current[key] ?? 0) + 1;
    latestCall.current[key] = call;
    setPending((current) => ({ ...current, [key]: { value, settled: false } }));
    rpc.call("set", { key, value }).then(
      () => {
        if (latestCall.current[key] !== call) return;
        if (settingsRef.current?.[key] === value) drop((k) => k !== key);
        else setPending((current) => ({ ...current, [key]: { value, settled: true } }));
      },
      (error: unknown) => {
        if (latestCall.current[key] !== call) return;
        drop((k) => k !== key);
        experimental_showErrorToast({ error, fallbackMessage: "Couldn't save Motion" });
      },
    );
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
              checked={pending[key]?.value ?? settings[key]}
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
  app.slots.experimental_appOverlay({ id: "smooth-caret", component: SmoothCaret });
});
