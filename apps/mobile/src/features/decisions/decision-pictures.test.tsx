// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DayPicture,
  FilingPicture,
  LetterPicture,
  MovePicture,
  OrderPicture,
  PairPicture,
  RoomPicture,
  ThingPicture,
  WeekPicture,
  WhenPicture,
} from "./decision-pictures";

const h = vi.hoisted(() => ({ scheme: "light" }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useColorScheme: () => h.scheme,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
afterEach(cleanup);

const at = "2026-12-18T15:00:00.000Z";
const timeZone = "America/Chicago";
const pictures = [
  [
    "a thing",
    <ThingPicture key="a" icon="mail" title="Rent" sub="Due Friday" value="$40" />,
    /Rent/,
  ],
  [
    "a thing in its workspace",
    <ThingPicture key="b" icon="mail" workspace="finances" title="Savings" />,
    /Savings/,
  ],
  [
    "a due day",
    <DayPicture key="c" at={at} timeZone={timeZone} workspace="tasks" title="Call Sam" />,
    /Call Sam/,
  ],
  ["room left", <RoomPicture key="d" title="Photos" used={0.9} sub="2 GB left" />, /2 GB left/],
  [
    "a time",
    <WhenPicture key="e" at={at} timeZone={timeZone} workspace="calendar" title="Lunch" />,
    /Lunch/,
  ],
  [
    "a move on one day",
    <MovePicture
      key="f"
      from={at}
      to="2026-12-18T19:00:00.000Z"
      timeZone={timeZone}
      workspace="calendar"
    />,
    /9/,
  ],
  [
    "a move to another day",
    <MovePicture
      key="g"
      from={at}
      to="2026-12-20T19:00:00.000Z"
      endsAt="2026-12-20T20:00:00.000Z"
      timeZone={timeZone}
      workspace="calendar"
    />,
    /9/,
  ],
  [
    "a pair",
    <PairPicture
      key="h"
      items={[
        { key: "one", title: "Checking", sub: "Now" },
        { key: "two", title: "Savings", color: "#008236" },
      ]}
    />,
    /CheckingNow.*Savings/,
  ],
  ["a letter", <LetterPicture key="i" leading={null} to="Jo" words="I agree." />, /To Jo.*I agree/],
  [
    "mail that came in",
    <LetterPicture key="j" leading={null} from="Dana" words="Can you come?" />,
    /Dana.*Can you come/,
  ],
  [
    "a filing rule",
    <FilingPicture key="k" who="Shop news" where="Newsletters" icon="mail" />,
    /Shop news.*Newsletters/,
  ],
  [
    "a week",
    <WeekPicture
      key="l"
      days={[
        { key: "1", letter: "M", done: true, offered: false },
        { key: "2", letter: "T", done: false, offered: true },
        { key: "3", letter: "W", done: false, offered: false },
      ]}
    />,
    /M.*T.*W/,
  ],
  ["an order", <OrderPicture key="m" names={["Stretch", "Read"]} />, /Stretch.*Read/],
] as const;

describe.each(["light", "dark"])("in %s mode", (scheme) => {
  it.each(pictures)("draws %s with its words", (_name, picture, words) => {
    h.scheme = scheme;
    const { container } = render(picture);
    expect(container.textContent).toMatch(words);
    expect(screen.queryByText(/undefined|NaN|Invalid/)).toBeNull();
  });
});
