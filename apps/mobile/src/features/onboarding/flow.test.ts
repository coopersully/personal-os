import { expect, it, vi } from "vitest";
import { bandLayout, bandOrder, foldedBand } from "./band-layout";
import { askedFrom, firstKept, greeting, type Offers, questions, resumeAt } from "./flow";
import { between } from "./glide";
import { minuteAt } from "./time-drag";

vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));

const everything: Offers = {
  code: true,
  phone: true,
  everything: true,
  imports: true,
  alerts: true,
  place: true,
  briefing: true,
};

it("asks a new iPhone account everything, and a browser only what a browser can do", () => {
  expect(questions(everything)).toEqual([
    "code",
    "phone",
    "workspaces",
    "imports",
    "alerts",
    "place",
    "briefing",
    "agent",
    "ready",
  ]);
  expect(questions({ ...everything, alerts: false, place: false, briefing: false })).toEqual([
    "code",
    "phone",
    "workspaces",
    "imports",
    "agent",
    "ready",
  ]);
});

it("leaves an account with only Finances nothing to choose", () => {
  expect(questions({ ...everything, everything: false, place: false, imports: false })).toEqual([
    "code",
    "phone",
    "alerts",
    "ready",
  ]);
});

it("resumes at the next question that is asked, from any version's saved step", () => {
  expect(resumeAt("welcome")).toBe("code");
  expect(resumeAt("workspaces")).toBe("workspaces");
  for (const step of ["verify_email", "google", "icloud", "finances"] as const)
    expect(resumeAt(step)).toBe("imports");
  expect(resumeAt("ready")).toBe("alerts");
  expect(askedFrom("alerts", ["workspaces", "agent", "ready"])).toBe("agent");
  expect(askedFrom("agent", ["workspaces", "ready"])).toBe("ready");
});

it("starts with every workspace the account may open, and later with its own choice", () => {
  const all = () => true;
  expect(firstKept("welcome", [], all)).toEqual(bandOrder);
  expect(firstKept("welcome", ["tasks"], all)).toEqual(bandOrder);
  expect(firstKept("google", ["tasks", "mail"], all)).toEqual(["mail", "tasks"]);
  expect(firstKept("welcome", [], (workspace) => workspace === "finances")).toEqual(["finances"]);
});

it("greets by first name, or without one", () => {
  expect(greeting("Sam Reed")).toBe("Morning, Sam.");
  expect(greeting("  ")).toBe("Morning.");
});

it("folds a workspace that was put away, and gives its room to the others", () => {
  const at = { mode: "pick", from: 200, room: 560, scale: 1 } as const;
  const all = bandLayout({ ...at, kept: bandOrder });
  const three = bandLayout({ ...at, kept: ["mail", "calendar", "tasks"] });
  expect(three.places.finances).toMatchObject({ height: foldedBand, open: 0, shown: 1 });
  expect(three.places.mail.height).toBeGreaterThan(all.places.mail.height);
  expect(all.height).toBeLessThanOrEqual(560);
  // In order, with nothing on top of anything else.
  for (const { places } of [all, three])
    bandOrder.slice(1).forEach((workspace, index) => {
      const above = places[bandOrder[index] ?? "mail"];
      expect(places[workspace].top).toBeGreaterThanOrEqual(above.top + above.height);
    });
});

it("scrolls on a small phone rather than squeeze a drawing into its words", () => {
  const small = bandLayout({ mode: "pick", kept: bandOrder, from: 200, room: 360, scale: 0.8 });
  expect(small.places.mail.height).toBeGreaterThanOrEqual(110);
  expect(small.height).toBeGreaterThan(360);
});

it("leaves out what was put away at the end, and hides them all in between", () => {
  const end = bandLayout({ mode: "ready", kept: ["mail"], from: 0, room: 500, scale: 1 });
  expect(end.places.mail).toMatchObject({ shown: 1, check: 0 });
  expect(end.places.tasks.shown).toBe(0);
  const away = bandLayout({ mode: "away", kept: bandOrder, from: 0, room: 500, scale: 1 });
  expect(away.height).toBe(0);
  expect(bandOrder.every((workspace) => away.places[workspace].shown === 0)).toBe(true);
});

it("turns around from wherever a header has got to", () => {
  expect(between({ y: 0, x: 10 }, { y: 100, x: 20 }, 0.5)).toEqual({ y: 50, x: 15 });
});

it("reads a drag as a quarter hour between five and ten", () => {
  expect(minuteAt(-50, 350)).toBe(300);
  expect(minuteAt(900, 350)).toBe(600);
  expect(minuteAt(175, 350)).toBe(450);
  expect(minuteAt(130, 350) % 15).toBe(0);
});
