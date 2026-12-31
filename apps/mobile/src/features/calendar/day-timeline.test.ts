import { expect, it } from "vitest";
import { hourWord, minuteWord } from "./day-timeline";

it("writes hours and minutes the way the page does", () => {
  expect([0, 9, 12, 13].map(hourWord)).toEqual(["12", "9", "Noon", "1"]);
  expect([0, 545, 720, 900].map(minuteWord)).toEqual(["12:00", "9:05", "12:00", "3:00"]);
});
