// Pinned benchmark profiles for the Vite vs Expo web performance baseline (NOH-144).
// Change a value here only together with docs/engineering/web-performance-baseline.md and a
// fresh baseline; budgets are relative to numbers taken under exactly these settings.
import { devices } from "@playwright/test";

export const perfApiPort = 8897;
export const perfOrigins = {
  vite: "http://127.0.0.1:5274",
  expo: "http://127.0.0.1:5284",
} as const;
export type Artifact = keyof typeof perfOrigins;

export const fixtureAccount = "demo-full";

export type DeviceProfile = {
  name: "desktop" | "mobile";
  context: (typeof devices)[string];
  /** CDP Network.emulateNetworkConditions; null leaves loopback unthrottled. */
  network: { latency: number; downloadThroughput: number; uploadThroughput: number } | null;
  /** CDP Emulation.setCPUThrottlingRate; 1 is unthrottled. */
  cpuSlowdown: number;
};

export const deviceProfiles: DeviceProfile[] = [
  {
    name: "desktop",
    context: devices["Desktop Chrome"],
    network: null,
    cpuSlowdown: 1,
  },
  {
    // Mid-tier phone: Pixel 5 viewport/UA (Chromium), "Fast 4G"-like link and 4x CPU.
    name: "mobile",
    context: devices["Pixel 5"],
    network: {
      latency: 150,
      downloadThroughput: (9 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
    },
    cpuSlowdown: 4,
  },
];

export const samplesPerCell = Number(process.env.PERF_SAMPLES ?? 5);
