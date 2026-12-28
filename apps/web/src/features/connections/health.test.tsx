// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { ConnectedAccountHealth } from "@personal-os/domain";
import { connectionHealth, visibleConnectorRefreshInterval } from "./health.js";

const baseHealth: ConnectedAccountHealth = {
  message: null,
  nextSyncAt: null,
  recovery: null,
  state: "ready",
};

describe("connection health presentation", () => {
  it("projects legacy account states without exposing legacy error details", () => {
    expect(connectionHealth({ health: baseHealth, syncStatus: "error" })).toBe(baseHealth);
    expect(connectionHealth({ syncStatus: "syncing" })).toMatchObject({ state: "syncing" });
    expect(connectionHealth({ syncStatus: "error" })).toMatchObject({
      message: "This connection needs attention. nohmi is resolving this.",
      state: "service_attention",
    });
    expect(connectionHealth({ syncStatus: "idle" })).toMatchObject({ state: "ready" });
  });

  it("refreshes only while connection health is visible", () => {
    const visibility = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    expect(visibleConnectorRefreshInterval()).toBe(30_000);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    expect(visibleConnectorRefreshInterval()).toBe(false);
    if (visibility) Object.defineProperty(Document.prototype, "visibilityState", visibility);
    Reflect.deleteProperty(document, "visibilityState");
  });
});
