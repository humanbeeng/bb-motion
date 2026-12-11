import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { MOTION_KEYS, SETTINGS } from "./motion";

export const rpcContract = defineRpcContract({
  set: {
    input: z.object({ key: z.enum(MOTION_KEYS), value: z.boolean() }),
    output: z.null(),
  },
});

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define(SETTINGS);
  bb.rpc.register(rpcContract, {
    // Writes the declared setting, which refreshes every open window's
    // useSettings, the plugin page included.
    async set({ key, value }) {
      await settings.experimental_set({ [key]: value });
      return null;
    },
  });
}
