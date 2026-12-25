import {
  type Computer,
  type ComputerEvent,
  type ComputerOverview,
  type ComputerQuestion,
  computersSentence,
  formatStorage,
} from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg from "react-native-svg";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { dayAndTime, relativeTime } from "../../components/when";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { RoomPicture, ThingPicture } from "../decisions/decision-pictures";
import { DecisionStack } from "../decisions/decision-stack";
import { PageRow, RowGroup, SectionTitle } from "../tasks/page-parts";
import { SkyButton } from "./agents-overview";
import { ComputerLineUp } from "./computers-art";
import {
  useAnswerComputer,
  useComputerDay,
  useComputers,
  useComputersAlert,
} from "./computers-data";
import { computerLine, computerPalettes, computerPlaces, computerRoomLine } from "./computers-look";
import { DeviceFacts, DeviceWake } from "./device-facts";
import { LoadState, PageBar, PageButton, PageNote } from "./phone-page";

const open = (path: string) => () => router.push(path as Href);
export const devicePath = (id: string) => `/settings/devices/computer?id=${id}` as Href;
export const deviceIcon = ({ kind }: Pick<Computer, "kind">) =>
  kind === "laptop" ? "laptop" : "monitor";
/** What nohmi reads from a computer. Setup and an empty page both say it. */
export const whatIsRead =
  "Storage, memory, processor, temperature, battery and updates. Never what’s in your files, on your screen or what you type.";

const addAction: RowAction = {
  id: "add",
  label: "Add a computer",
  icon: "add",
  onPress: open("/settings/devices/add"),
};
const eventLook = {
  action: { icon: "check", color: rowTone.done },
  update: { icon: "refresh", color: rowTone.gray },
  restart: { icon: "power", color: rowTone.gray },
  added: { icon: "add", color: rowTone.gray },
} as const satisfies Record<ComputerEvent["kind"], { icon: string; color: string }>;

function useDevicesHome() {
  const query = useComputers();
  useComputersAlert(query);
  const data = query.data;
  const today = useComputerDay();
  const said = data?.computers.length
    ? computersSentence(data.computers, today, data.question)
    : null;
  return {
    query,
    data,
    title:
      said?.title ??
      (data ? "Add your computers" : query.isError ? "Devices" : "Checking your computers"),
    detail: said
      ? said.detail
      : data
        ? "See that they’re okay, and have nohmi wake or restart them."
        : undefined,
    palette: computerPalettes[said?.tone ?? "okay"],
    drawing: data?.computers
      .map((computer) => `${computer.name}, ${computerRoomLine(computer)}`)
      .join(". "),
  };
}

/** Settings, Devices: the person's computers, how full they are and what needs them. */
export function DevicesScreen() {
  const { state, session } = useAuth();
  if (!state.user) return null;
  const key = `${state.user.id}:${session.epoch()}`;
  return hasPictures ? <Phone key={key} /> : <Desk key={key} />;
}

const lineUp = { base: 150, height: 236 };

function Phone() {
  const home = useDevicesHome();
  const { data } = home;
  const some = !!data?.computers.length;
  return (
    <View style={{ flex: 1 }}>
      <PageBar title="Devices" menu={[addAction]} back={{ label: "Settings", href: "/settings" }} />
      <PictureScreen
        tabBar={false}
        refreshScope={["settings"]}
        picture={{
          palette: home.palette,
          title: home.title,
          waiting: !data && !home.query.isError,
          detail: home.detail,
          art: some && <ComputerLineUp computers={data.computers} width={390} base={lineUp.base} />,
          artHeight: some ? lineUp.height : 40,
          artLabel: home.drawing || undefined,
        }}
      >
        {!data ? (
          <LoadState query={home.query} label="Loading computers" />
        ) : some ? (
          <>
            <Question question={data.question} computers={data.computers} />
            <RowGroup>
              {data.computers.map((computer) => (
                <PageRow
                  key={computer.id}
                  leading={<RowTile icon={deviceIcon(computer)} color={rowTone.ink} />}
                  title={computer.name}
                  detail={computerLine(computer, relativeTime)}
                  onPress={() => router.push(devicePath(computer.id))}
                />
              ))}
            </RowGroup>
            <Lately events={data.lately} />
          </>
        ) : (
          <Empty />
        )}
      </PictureScreen>
    </View>
  );
}

function Empty() {
  return (
    <>
      <PageNote text={`What nohmi reads: ${whatIsRead}`} />
      <View style={{ alignItems: "flex-end" }}>
        <PageButton primary label={addAction.label} onPress={addAction.onPress} />
      </View>
    </>
  );
}

/** The one question about a computer, on the same card every other decision uses. */
export function Question({
  question,
  computers,
}: {
  question: ComputerQuestion | null;
  computers?: readonly Computer[];
}) {
  const answer = useAnswerComputer();
  return (
    <DecisionStack
      count={null}
      decisions={question ? [computerCard(question, computers)] : []}
      decide={(card, side) => answer(card.asked, side)}
    />
  );
}

/** A question about a computer as a card. Today shows the same one. */
export const computerCard = (question: ComputerQuestion, computers: readonly Computer[] = []) => {
  const room = computers.find(({ id }) => id === question.computerId)?.room;
  const about = roomQuestions.has(question.kind) && room;
  return {
    key: `computer:${question.id}`,
    workspace: "tasks" as const,
    from: { label: question.computerName, icon: "monitor" as const },
    question: question.title,
    ...(about ? { detail: `${formatStorage(about.freeBytes)} free` } : {}),
    reason: question.detail,
    picture: about ? (
      <RoomPicture
        title={question.computerName}
        used={about.usedBytes / about.totalBytes}
        sub={`${formatStorage(about.freeBytes)} free`}
      />
    ) : (
      <ThingPicture icon="monitor" title={question.computerName} />
    ),
    yesLabel: question.yes,
    noLabel: question.no,
    ...(question.files && {
      more: "See the files",
      onMore: open(`/settings/devices/files?id=${question.computerId}`),
    }),
    asked: question,
  };
};
const roomQuestions: ReadonlySet<ComputerQuestion["kind"]> = new Set(["clear", "room"]);

function Lately({ events }: { events: ComputerOverview["lately"] }) {
  if (!events.length) return null;
  return (
    <>
      <SectionTitle title="Lately" />
      <RowGroup>
        {events.map((event) => (
          <PageRow
            key={event.id}
            leading={<RowTile {...eventLook[event.kind]} />}
            title={event.title}
            detail={[event.detail, dayAndTime(event.at)].filter(Boolean).join(". ")}
          />
        ))}
      </RowGroup>
    </>
  );
}

const side = 28;
/** The same page beside the sidebar: the drawing across the window, then a column for each one. */
function Desk() {
  const t = useTheme();
  const home = useDevicesHome();
  const [width, setWidth] = useState(0);
  const { data, palette } = home;
  const some = !!data?.computers.length;
  const wide = width >= 700;
  const inner = Math.max(0, width - side * 2);
  const { scale } = computerPlaces(data?.computers.length ?? 1, inner, 1.7);
  const base = Math.round(96 * scale) + 14;
  return (
    <Screen edgeToEdge refreshScope={["settings"]}>
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <View
          style={{
            paddingTop: 26,
            paddingBottom: 40,
            paddingHorizontal: side,
            backgroundColor: palette.top,
            experimental_backgroundImage: `linear-gradient(${palette.top}, ${palette.bottom})`,
          }}
        >
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300 }}>
              <Text
                accessibilityRole="header"
                style={{
                  color: palette.ink,
                  fontSize: wide ? 40 : 33,
                  lineHeight: wide ? 44 : 36,
                  fontWeight: "700",
                  letterSpacing: -1,
                }}
              >
                {home.title}
              </Text>
              {home.detail && (
                <Text style={{ color: palette.ink, fontSize: 17, lineHeight: 24, marginTop: 6 }}>
                  {home.detail}
                </Text>
              )}
            </View>
            {data && <SkyButton solid label={addAction.label} onPress={addAction.onPress} />}
          </View>
          {some && inner > 0 && (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={home.drawing}
              style={{ marginTop: 18 }}
            >
              <Svg width={inner} height={base + 56} viewBox={`0 0 ${inner} ${base + 56}`}>
                <ComputerLineUp
                  computers={data.computers}
                  width={inner}
                  base={base}
                  largest={1.7}
                />
              </Svg>
            </View>
          )}
        </View>
        <View
          style={{
            marginTop: -26,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            backgroundColor: t.canvas,
            paddingHorizontal: wide ? side : 18,
            paddingVertical: 20,
            gap: 24,
          }}
        >
          {data ? (
            some ? (
              <>
                {data.question && (
                  <View style={{ maxWidth: 560, width: "100%" }}>
                    <Question question={data.question} computers={data.computers} />
                  </View>
                )}
                <Columns width={inner}>
                  {data.computers.map((computer) => (
                    <DeviceColumn key={computer.id} computer={computer} />
                  ))}
                </Columns>
                {data.lately.length > 0 && (
                  <View style={{ maxWidth: 680, width: "100%", gap: 12 }}>
                    <Lately events={data.lately} />
                  </View>
                )}
              </>
            ) : (
              <PageNote text={`What nohmi reads: ${whatIsRead}`} />
            )
          ) : (
            <LoadState query={home.query} label="Loading computers" />
          )}
        </View>
      </View>
    </Screen>
  );
}

function Columns({ width, children }: { width: number; children: readonly ReactNode[] }) {
  const across = Math.max(1, Math.min(children.length, 4, Math.floor((width + side) / 300)));
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: side }}>
      {children.map((child, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: the child inside has its own key.
          key={index}
          style={{
            width: across > 1 ? (width - side * (across - 1)) / across - 0.5 : "100%",
            gap: 12,
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

function DeviceColumn({ computer }: { computer: Computer }) {
  return (
    <>
      <SectionTitle title={computer.name} />
      <DeviceFacts computer={computer} />
      {!computer.on && <DeviceWake computer={computer} />}
      <RowGroup>
        <PageRow title="Open" onPress={() => router.push(devicePath(computer.id))} />
      </RowGroup>
    </>
  );
}
