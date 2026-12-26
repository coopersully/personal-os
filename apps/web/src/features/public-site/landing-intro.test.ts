// @vitest-environment jsdom
const animate = vi.hoisted(() => vi.fn());
vi.mock("motion/mini", () => ({ animate }));

const load = async () => {
  vi.resetModules();
  return import("./landing-intro.js");
};
const reduceMotion = (matches: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches && query.includes("reduce"),
  }));

beforeEach(() => {
  document.body.innerHTML = '<main class="public-landing"></main>';
  animate.mockReset().mockImplementation(() => Object.assign(Promise.resolve(), { stop: vi.fn() }));
  reduceMotion(false);
});
afterEach(() => vi.unstubAllGlobals());

it("covers the page once, then uncovers it when the page is ready", async () => {
  const { startLandingIntro } = await load();
  const ready = vi.fn();
  window.addEventListener("nohmi:landing-ready", ready, { once: true });
  const reveal = startLandingIntro();
  expect(document.querySelector(".landing-curtain")).toHaveAttribute("aria-hidden", "true");
  expect(startLandingIntro()).toBeUndefined();
  await reveal?.(Promise.resolve());
  expect(document.querySelector(".landing-curtain")).toBeNull();
  expect(document.querySelector(".public-landing")).toHaveAttribute("data-revealing");
  expect(ready).toHaveBeenCalledOnce();
});

it("never holds the page back: a removed curtain or a failed animation still ends", async () => {
  const removed = await load();
  const reveal = removed.startLandingIntro();
  document.querySelector(".landing-curtain")?.remove();
  await reveal?.(Promise.resolve());
  expect(animate).not.toHaveBeenCalled();

  const failed = await load();
  animate.mockImplementation(() => {
    throw new Error("no animation support");
  });
  const second = failed.startLandingIntro();
  await expect(second?.(Promise.resolve())).rejects.toThrow("no animation support");
  expect(document.querySelector(".landing-curtain")).toBeNull();
});

it("skips the curtain when the person asked for less motion", async () => {
  reduceMotion(true);
  const { startLandingIntro } = await load();
  expect(startLandingIntro()).toBeUndefined();
  expect(document.querySelector(".landing-curtain")).toBeNull();
});

it("waits for the first screen's pictures, even one that cannot be read", async () => {
  const { heroReady } = await load();
  document.body.innerHTML =
    '<h1 class="site-hero-title"></h1><div class="site-stage"><img alt=""><img alt=""></div>';
  const [first, second] = document.querySelectorAll("img");
  Object.assign(first as object, { decode: vi.fn().mockRejectedValue(new Error("broken")) });
  Object.assign(second as object, { decode: undefined });
  await expect(heroReady(document)).resolves.toBeUndefined();
});
