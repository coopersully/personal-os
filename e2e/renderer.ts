export const renderer = process.env.PERSONAL_OS_E2E_RENDERER ?? "vite";
if (renderer !== "vite" && renderer !== "expo") {
  throw new Error("PERSONAL_OS_E2E_RENDERER must be vite or expo.");
}

export const webPort =
  process.env.PERSONAL_OS_E2E_WEB_PORT ?? (renderer === "expo" ? "5194" : "5174");
export const apiPort =
  process.env.PERSONAL_OS_E2E_API_PORT ?? (renderer === "expo" ? "8817" : "8797");
export const webUrl = `http://127.0.0.1:${webPort}`;
