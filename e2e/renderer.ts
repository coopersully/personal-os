// expo-export: the static Expo web export that ships, behind production-like serving rules (see
// e2e/export-host.ts). expo: the Metro dev server, for iterating without a new export.
const renderers = ["expo", "expo-export"] as const;
export type Renderer = (typeof renderers)[number];

const selected = process.env.PERSONAL_OS_E2E_RENDERER ?? "expo-export";
if (!renderers.includes(selected as Renderer)) {
  throw new Error("PERSONAL_OS_E2E_RENDERER must be expo or expo-export.");
}
export const renderer = selected as Renderer;

const defaultPorts: Record<Renderer, { web: string; api: string }> = {
  expo: { web: "5194", api: "8817" },
  "expo-export": { web: "5184", api: "8807" },
};
export const webPort = process.env.PERSONAL_OS_E2E_WEB_PORT ?? defaultPorts[renderer].web;
export const apiPort = process.env.PERSONAL_OS_E2E_API_PORT ?? defaultPorts[renderer].api;
export const webUrl = `http://127.0.0.1:${webPort}`;
