// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ animate: vi.fn() }));
vi.mock("motion/mini", () => ({ animate: h.animate }));

const curtain = () => document.querySelector(".landing-curtain");
const reduceMotion = (matches: boolean) =>
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches }));
/** A fresh page, which has not played the intro. */
const load = async () => {
  vi.resetModules();
  return import("./landing-intro");
};

beforeEach(() => {
  reduceMotion(false);
  h.animate
    .mockReset()
    .mockImplementation(() => Object.assign(Promise.resolve(), { stop: vi.fn() }));
  document.body.innerHTML = '<main class="public-landing"></main>';
});
afterEach(() => vi.unstubAllGlobals());

it("covers the page once, then uncovers it when the hero is ready", async () => {
  const { startLandingIntro } = await load();
  const ready = vi.fn();
  window.addEventListener("nohmi:landing-ready", ready, { once: true });
  const finish = startLandingIntro();
  expect(curtain()).not.toBeNull();
  expect(startLandingIntro()).toBeUndefined();
  await finish?.(Promise.resolve());
  expect(curtain()).toBeNull();
  expect(document.querySelector("[data-revealing]")).not.toBeNull();
  expect(ready).toHaveBeenCalledOnce();
});

it("plays nothing for someone who reduced motion", async () => {
  reduceMotion(true);
  const { startLandingIntro } = await load();
  expect(startLandingIntro()).toBeUndefined();
  expect(curtain()).toBeNull();
});

it("says the page is ready when the curtain is gone or the animation fails", async () => {
  const ready = vi.fn();
  window.addEventListener("nohmi:landing-ready", ready);
  const gone = (await load()).startLandingIntro();
  curtain()?.remove();
  await gone?.(Promise.resolve());
  expect(h.animate).not.toHaveBeenCalled();
  // Leaving the page while the mark still pulses.
  let answer = () => {};
  const left = (await load()).startLandingIntro()?.(
    new Promise<void>((done) => {
      answer = done;
    }),
  );
  await vi.waitFor(() => expect(h.animate).toHaveBeenCalledTimes(2));
  const pulse = h.animate.mock.results[1]?.value;
  curtain()?.remove();
  answer();
  await left;
  expect(pulse.stop).toHaveBeenCalledOnce();
  expect(h.animate).toHaveBeenCalledTimes(2);
  expect(document.querySelector("[data-revealing]")).toBeNull();
  h.animate.mockImplementation(() => Promise.reject(new Error("unsupported")));
  const failed = (await load()).startLandingIntro();
  await expect(failed?.(Promise.resolve())).rejects.toThrow("unsupported");
  expect(curtain()).toBeNull();
  expect(ready).toHaveBeenCalledTimes(3);
  window.removeEventListener("nohmi:landing-ready", ready);
});

it("waits for the hero's pictures, even one that can't be decoded", async () => {
  const { heroReady } = await load();
  const root = document.createElement("div");
  root.innerHTML = '<h1 class="site-hero-title"></h1><div class="site-stage"><img><img></div>';
  const [broken] = root.querySelectorAll("img");
  let fail = () => {};
  const decode = vi.fn(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error("broken"));
      }),
  );
  Object.assign(broken as HTMLImageElement, { decode });
  const ready = vi.fn();
  const waiting = heroReady(root).then(ready);
  await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
  await new Promise((done) => setTimeout(done));
  expect(ready).not.toHaveBeenCalled();
  fail();
  await waiting;
  expect(ready).toHaveBeenCalledOnce();
  await expect(heroReady(document.createElement("div"))).resolves.toBeUndefined();
});
