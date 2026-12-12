import { afterEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  haptic: vi.fn(async () => {}),
  play: vi.fn(),
  module: undefined as undefined | { play: () => void },
}));
vi.mock("expo-haptics", () => ({
  notificationAsync: h.haptic,
  NotificationFeedbackType: { Success: "success" },
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => h.module }));
afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

it("confirms a check on iOS with a success haptic and the short system sound", async () => {
  h.module = { play: h.play };
  const { checkFeedback } = await import("./completion-feedback.ios");
  checkFeedback();
  expect(h.haptic).toHaveBeenCalledWith("success");
  expect(h.play).toHaveBeenCalledOnce();
});

it("still gives the haptic when a build lacks the sound module or the sound fails", async () => {
  h.module = undefined;
  (await import("./completion-feedback.ios")).checkFeedback();
  expect(h.haptic).toHaveBeenCalledOnce();
  vi.resetModules();
  h.module = {
    play: () => {
      throw Error("audio session unavailable");
    },
  };
  const { checkFeedback } = await import("./completion-feedback.ios");
  expect(checkFeedback).not.toThrow();
  expect(h.haptic).toHaveBeenCalledTimes(2);
});

it("gives Android the success haptic", async () => {
  (await import("./completion-feedback.native")).checkFeedback();
  expect(h.haptic).toHaveBeenCalledWith("success");
});

it("plays a quiet tone in browsers that allow audio and stays quiet where they do not", async () => {
  const start = vi.fn();
  const node = () => ({
    connect: vi.fn(),
    start,
    stop: vi.fn(),
    type: "",
    frequency: { setValueAtTime: vi.fn() },
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
  });
  class FakeContext {
    currentTime = 0;
    destination = {};
    createGain = node;
    createOscillator = node;
  }
  vi.stubGlobal("AudioContext", FakeContext);
  (await import("./completion-feedback.web")).checkFeedback();
  expect(start).toHaveBeenCalledOnce();
  vi.resetModules();
  vi.stubGlobal("AudioContext", undefined);
  const quiet = await import("./completion-feedback.web");
  expect(quiet.checkFeedback).not.toThrow();
  vi.unstubAllGlobals();
});
