// vite: the shipping Vite build. expo: the Metro dev server. expo-export: the static Expo web
// export behind production-like serving rules (see e2e/export-host.ts).
const renderers = ["vite", "expo", "expo-export"] as const;
export type Renderer = (typeof renderers)[number];

const selected = process.env.PERSONAL_OS_E2E_RENDERER ?? "vite";
if (!renderers.includes(selected as Renderer)) {
  throw new Error("PERSONAL_OS_E2E_RENDERER must be vite, expo or expo-export.");
}
export const renderer = selected as Renderer;

const defaultPorts: Record<Renderer, { web: string; api: string }> = {
  vite: { web: "5174", api: "8797" },
  expo: { web: "5194", api: "8817" },
  "expo-export": { web: "5184", api: "8807" },
};
export const webPort = process.env.PERSONAL_OS_E2E_WEB_PORT ?? defaultPorts[renderer].web;
export const apiPort = process.env.PERSONAL_OS_E2E_API_PORT ?? defaultPorts[renderer].api;
export const webUrl = `http://127.0.0.1:${webPort}`;
