import type { WorkspaceAccess } from "@personal-os/client-features/navigation";
import type { ReactNode } from "react";
import { Circle, G, Path } from "react-native-svg";
import { type PicturePalette, picturePalette } from "../../components/picture-palette";
import { arcPath, arcPoints } from "../briefing/ritual-geometry";
import type { DaySky } from "../calendar/day-sky";
import { DaySkyPicture, daySkyHeight } from "../calendar/day-sky-picture";
import { RunwayPicture } from "../finances/overview-picture";
import { buildRunway, runwayHeight, runwayShape } from "../finances/runway";
import { InboxArt, inboxPictureHeight } from "../mail/inbox-picture";
import { archHeight, TodayArch } from "../tasks/today-picture";

/** One page of the tour: a workspace's own drawing, with made-up numbers. */
export type TourPage = {
  workspace: "today" | "tasks" | "calendar" | "mail" | "finances";
  title: string;
  copy: string;
  /** The drawing in words, for people who can't see it. */
  description: string;
  palette: Required<PicturePalette>;
  screen: { title: string; detail: string; rows: readonly [string, string][] };
  artHeight: number;
  art: () => ReactNode;
};

const dawn: TourPage["palette"] = {
  top: "#aeaae6",
  middle: "#dcc3cd",
  bottom: "#ffdab5",
  ink: "#202024",
  dark: false,
};
const sunHeight = 190;
const hour = 60;

function SunArt() {
  const width = 330;
  const height = 130;
  const points = arcPoints(width, height, 5);
  return (
    <G transform="translate(30 18)">
      <Path
        d={arcPath(width, height)}
        fill="none"
        stroke="#202024"
        strokeOpacity={0.3}
        strokeWidth={2}
      />
      {points.map(({ x, y }, index) =>
        index === 2 ? (
          <G key={x}>
            <Circle cx={x} cy={y} r={34} fill="#ff8c2b" opacity={0.35} />
            <Circle cx={x} cy={y} r={24} fill="#ff8c2b" />
          </G>
        ) : (
          <Circle key={x} cx={x} cy={y} r={6} fill="#202024" opacity={index < 2 ? 1 : 0.45} />
        ),
      )}
    </G>
  );
}

const sampleDay: DaySky = {
  from: 7 * hour,
  to: 23 * hour,
  now: 12 * hour,
  blocks: [
    { start: 8 * hour, end: 9 * hour, color: "#7928ff", lane: 0, lanes: 1, finished: true },
    { start: 12.5 * hour, end: 13.5 * hour, color: "#005be6", lane: 0, lanes: 1, finished: false },
    { start: 18 * hour, end: 20 * hour, color: "#23784f", lane: 0, lanes: 1, finished: false },
  ],
  free: [{ start: 14 * hour, end: 17.5 * hour }],
};

function HillArt() {
  const runway = buildRunway({
    leftCents: 40_000,
    currency: "USD",
    today: "2030-01-04",
    until: "2030-01-15",
    bills: [
      { name: "Phone", date: "2030-01-07", cents: 15_000 },
      { name: "Power", date: "2030-01-11", cents: 25_000 },
    ],
  });
  return runway && <RunwayPicture shape={runwayShape(runway)} />;
}

const pages: readonly TourPage[] = [
  {
    workspace: "today",
    title: "Start with Today",
    copy: "One sentence says what your day needs. In a ritual, the sun moves along its path as you finish each step.",
    description: "A morning sky. The sun is halfway along its path, above two things to do.",
    palette: dawn,
    screen: {
      title: "Two things need you",
      detail: "Then the afternoon is yours.",
      rows: [
        ["Water the plants", "Due today"],
        ["Lunch with a friend", "12:30 PM"],
      ],
    },
    artHeight: sunHeight,
    art: () => <SunArt />,
  },
  {
    workspace: "tasks",
    title: "Build your day, stone by stone",
    copy: "Every task today is a stone in the arch. Finished ones turn solid, and the gold ring is next.",
    description: "An arch of eight stones. Five are finished and the sixth is next.",
    palette: picturePalette.tasks,
    screen: {
      title: "3 left today",
      detail: "Next, Water the plants.",
      rows: [
        ["Water the plants", "Home"],
        ["Return library books", "Errands"],
      ],
    },
    artHeight: archHeight,
    art: () => <TodayArch done={5} total={8} />,
  },
  {
    workspace: "calendar",
    title: "See the whole day at once",
    copy: "The sun is now. Blocks of color are events, and the pale gaps are free time.",
    description: "A day from morning to night, with three events and a free afternoon.",
    palette: picturePalette.calendar,
    screen: {
      title: "Lunch in 30 minutes",
      detail: "12:30 PM at the park.",
      rows: [
        ["Lunch with a friend", "12:30 PM"],
        ["Dinner", "6:00 PM"],
      ],
    },
    artHeight: daySkyHeight,
    art: () => <DaySkyPicture sky={sampleDay} />,
  },
  {
    workspace: "mail",
    title: "Know who is waiting",
    copy: "The open letter has waited longest for your reply. The small envelopes are mail already handled today.",
    description: "An open letter asking about a picnic, with handled mail around it.",
    palette: picturePalette.mail,
    screen: {
      title: "One person needs you",
      detail: "The rest is handled.",
      rows: [
        ["A friend", "Picnic on Saturday?"],
        ["Handled today", "9 emails"],
      ],
    },
    artHeight: inboxPictureHeight,
    art: () => (
      <InboxArt
        letter={{
          initial: "F",
          name: "A friend",
          about: "Picnic",
          lines: ["Are you free for a", "picnic on Saturday?"],
        }}
        waiting={1}
        handled={9}
      />
    ),
  },
  {
    workspace: "finances",
    title: "See your way to payday",
    copy: "The hill is your money. Each dot is a bill on the way, and the sun is your next paycheck.",
    description: "A green hill stepping down past two bills to the sun on payday.",
    palette: picturePalette.okay,
    screen: {
      title: "You’re okay",
      detail: "$400 left after bills until payday.",
      rows: [
        ["Phone", "$150"],
        ["Power", "$250"],
      ],
    },
    artHeight: runwayHeight,
    art: () => <HillArt />,
  },
];

/** The pages for the workspaces this account can open. */
export const tourPages = (access: Pick<WorkspaceAccess, "includes">) =>
  pages.filter(({ workspace }) => access.includes(workspace));
