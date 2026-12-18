// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { ritualDeviceId } from "./device.web";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it("reuses the web host's browser device id and mints one only once", async () => {
  localStorage.setItem("nohmi.ritual-device", "web-device");
  await expect(ritualDeviceId()).resolves.toBe("web-device");
  localStorage.clear();
  const minted = await ritualDeviceId();
  expect(minted).toMatch(/^[0-9a-f-]{36}$/);
  await expect(ritualDeviceId()).resolves.toBe(minted);
  expect(localStorage.getItem("nohmi.ritual-device")).toBe(minted);
});

it("rejects when browser storage is unavailable, so the save reports its failure", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Storage disabled");
  });
  await expect(ritualDeviceId()).rejects.toThrow("Storage disabled");
});
