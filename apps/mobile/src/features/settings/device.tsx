import {
  aboutComputer,
  byteWords,
  type Computer,
  type ComputerOverview,
  roomSentence,
  theComputer,
} from "@personal-os/domain";
import { type Href, Redirect, router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import Svg from "react-native-svg";
import { Field } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { MeterFill } from "../../components/motion";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { tabular, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { ComputerShape, StorageHillArt } from "./computers-art";
import {
  openAction,
  useComputerChange,
  useComputerDay,
  useComputers,
  useComputersAlert,
} from "./computers-data";
import {
  computerPalettes,
  computerRoomLine,
  computerTone,
  longDay,
  storageHill,
} from "./computers-look";
import {
  canWake,
  FactRows,
  nowFacts,
  safetyFacts,
  storageFact,
  WakeButton,
  wakeNote,
} from "./device-facts";
import { Question } from "./devices";
import { useConnectedApps } from "./overview-data";
import { LoadState, PageBar, PageButton, PageFooter, PageNote, PhonePage } from "./phone-page";

export const devicesBack = { label: "Devices", href: "/settings/devices" };
const leave = () =>
  router.canGoBack() ? router.back() : router.replace("/settings/devices" as Href);

/** The computer a page is about, or what to show while it isn't known. */
export function useOneComputer() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const { state, session } = useAuth();
  const query = useComputers();
  useComputersAlert(query);
  const computer = query.data?.computers.find((item) => item.id === id);
  const instead: ReactNode = !state.user ? null : !query.data ? (
    <PhonePage refreshScope={["settings"]}>
      <PageBar title="Computer" back={devicesBack} />
      <LoadState query={query} label="Loading computer" />
    </PhonePage>
  ) : (
    <Redirect href={"/settings/devices" as Href} />
  );
  return {
    computer: state.user ? computer : undefined,
    overview: query.data,
    instead,
    key: `${state.user?.id}:${session.epoch()}:${id}`,
  };
}

export function DeviceScreen() {
  const { computer, overview, instead, key } = useOneComputer();
  return computer && overview ? (
    <Device key={key} computer={computer} overview={overview} />
  ) : (
    instead
  );
}

const phoneHill = { width: 390, height: 208 };

function Device({ computer, overview }: { computer: Computer; overview: ComputerOverview }) {
  const change = useComputerChange();
  const today = useComputerDay();
  const [renaming, setRenaming] = useState(false);
  // A window has its own width, so the drawing is made for it instead of stretched.
  const [deskWidth, setDeskWidth] = useState(0);
  const hillSize = hasPictures ? phoneHill : { width: deskWidth || 640, height: 240 };
  if (renaming) return <Rename computer={computer} onDone={() => setRenaming(false)} />;
  const { on, room, name, lastSeenAt } = computer;
  const tone = computerTone(computer);
  // It may have been turned on by hand since, and then an old try says nothing about now.
  const failedWake = computer.actions.find(
    ({ kind, status, finishedAt }) =>
      kind === "wake" &&
      status === "failed" &&
      !!finishedAt &&
      Date.parse(finishedAt) > Date.parse(lastSeenAt ?? finishedAt),
  );
  const missed = !on && !openAction(computer, "wake") && failedWake;
  const title = !lastSeenAt
    ? "Waiting to hear from it"
    : missed
      ? "It didn’t wake up"
      : !on
        ? `${aboutComputer(name)} is off`
        : room
          ? `${byteWords(room.freeBytes)} free`
          : name;
  const detail = !lastSeenAt
    ? "It reports as soon as its setup finishes."
    : missed
      ? (failedWake.reason ?? "nohmi tried for three minutes.")
      : !on
        ? `Last heard from ${longDay(lastSeenAt)}.`
        : (roomSentence(computer, today) ?? undefined);
  const hill = on && room ? storageHill(computer.days, room, today, hillSize) : null;
  const art =
    hill && room ? (
      <StorageHillArt
        hill={hill}
        full={`Full, ${byteWords(room.totalBytes)}`}
        tight={tone === "tight"}
        {...hillSize}
      />
    ) : (
      <ComputerShape
        computer={computer}
        x={hillSize.width / 2}
        base={164}
        scale={computer.kind === "mini" ? 2.1 : 1.6}
      />
    );
  const height = hill ? hillSize.height : 204;
  const label = hill
    ? `Storage in use over the last ${hill.sinceDays} days, against ${byteWords(room?.totalBytes ?? 0)}.`
    : `${name}, ${computerRoomLine(computer)}`;
  const menu: RowAction[] = [
    { id: "rename", label: "Rename", icon: "edit", onPress: () => setRenaming(true) },
    {
      id: "remove",
      label: "Remove",
      icon: "trash",
      destructive: true,
      menuOnly: true,
      onPress: () =>
        confirm(
          `Remove ${theComputer(name)}?`,
          "nohmi forgets its numbers and stops hearing from it. You can add it again.",
          () =>
            void change
              .run(
                async (api) => change.show(await api.removeComputer(computer.id)),
                `${name} is removed`,
                "Removing…",
              )
              .then(({ ok }) => ok && leave()),
          true,
        ),
    },
  ];
  const question = overview.question?.computerId === computer.id ? overview.question : null;
  const body = (
    <>
      {question && <Question question={question} />}
      {on ? (
        <>
          <Uses computer={computer} />
          <SectionTitle title="Right now" />
          <FactRows facts={nowFacts(computer)} />
        </>
      ) : missed ? (
        <>
          <SectionTitle title="Most likely" />
          <RowGroup>
            <PageRow
              leading={<RowTile icon="power" color={rowTone.ink} />}
              title="It’s shut down, not asleep"
              detail="Turn it on once by hand"
            />
            <PageRow
              leading={<RowTile icon="location" color={rowTone.ink} />}
              title="It’s not on your home network"
              detail={`${computer.wokenBy ? aboutComputer(computer.wokenBy) : "Your other computer"} can only wake what’s at home`}
            />
          </RowGroup>
        </>
      ) : (
        lastSeenAt && (
          <FactRows facts={[storageFact(computer, today), ...safetyFacts(computer).slice(1)]} />
        )
      )}
      {on && (
        <>
          <SectionTitle title="Safety" />
          <FactRows facts={safetyFacts(computer)} />
        </>
      )}
      {!on && !missed && lastSeenAt && (
        <>
          <SectionTitle title="Waking it" />
          <PageNote text={wakeNote(computer)} />
        </>
      )}
      <Doing computer={computer} />
    </>
  );
  const footer =
    !on && lastSeenAt && canWake(computer) ? (
      <WakeButton computer={computer} label={missed ? "Try again" : "Wake it up"} />
    ) : null;
  const palette = computerPalettes[tone];
  if (!hasPictures)
    return (
      <PhonePage refreshScope={["settings"]} footer={footer}>
        <PageBar title={name} menu={menu} back={devicesBack} />
        <View
          onLayout={({ nativeEvent }) => setDeskWidth(Math.round(nativeEvent.layout.width))}
          style={{
            borderRadius: 26,
            overflow: "hidden",
            paddingTop: 22,
            backgroundColor: palette.top,
            experimental_backgroundImage: `linear-gradient(${palette.top}, ${palette.bottom})`,
          }}
        >
          <View style={{ paddingHorizontal: 22, gap: 4 }}>
            <Text style={{ color: palette.ink, fontSize: 15, fontWeight: "600" }}>{name}</Text>
            <Text
              accessibilityRole="header"
              style={{ color: palette.ink, fontSize: 34, lineHeight: 38, fontWeight: "700" }}
            >
              {title}
            </Text>
            {detail && <Text style={{ color: palette.ink, fontSize: 16 }}>{detail}</Text>}
          </View>
          <View accessible accessibilityRole="image" accessibilityLabel={label}>
            <Svg
              width="100%"
              height={height}
              viewBox={`0 0 ${hillSize.width} ${height}`}
              preserveAspectRatio="xMidYMax meet"
            >
              {art}
            </Svg>
          </View>
        </View>
        {body}
      </PhonePage>
    );
  return (
    <View style={{ flex: 1 }}>
      <PageBar title={name} menu={menu} back={devicesBack} />
      <PictureScreen
        tabBar={false}
        refreshScope={["settings"]}
        picture={{ palette, title, detail, art, artHeight: height, artLabel: label }}
      >
        {body}
      </PictureScreen>
      {footer && <PageFooter>{footer}</PageFooter>}
    </View>
  );
}

const useColors = ["#5a5ad1", "#0f7a7a", "#7a45c9", "#b8480b", rowTone.gray];
/** What fills the disk, biggest first, measured once a day on the computer itself. */
function Uses({ computer }: { computer: Computer }) {
  const t = useTheme();
  const items = (computer.storage?.items ?? [])
    .filter(({ bytes }) => bytes >= 1_000_000_000)
    .sort((a, b) => b.bytes - a.bytes);
  const total = computer.room?.totalBytes;
  if (!items.length || !total) return null;
  return (
    <>
      <SectionTitle title="What’s using it" />
      <RowGroup>
        {items.map(({ name, bytes }, index) => {
          const color = useColors[Math.min(index, useColors.length - 1)] ?? rowTone.gray;
          return (
            <View
              key={name}
              accessible
              accessibilityLabel={`${name}, ${byteWords(bytes)}`}
              style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: "500" }}>
                  {name}
                </Text>
                <Text style={{ color: t.secondary, fontSize: 16, ...tabular }}>
                  {byteWords(bytes)}
                </Text>
              </View>
              <View
                style={{ height: 7, borderRadius: 4, overflow: "hidden", backgroundColor: t.line }}
              >
                <MeterFill
                  percent={(bytes / total) * 100}
                  style={{ height: 7, borderRadius: 4, backgroundColor: color }}
                />
              </View>
            </View>
          );
        })}
      </RowGroup>
    </>
  );
}

const failedLately = (computer: Computer, kind: "restart" | "restart_nohmi") =>
  computer.actions.some((action) => action.kind === kind && action.status === "failed");

/** What can be done to it now, and who else may. */
function Doing({ computer }: { computer: Computer }) {
  const change = useComputerChange();
  const { can, cleanup, name } = computer;
  const restart = (kind: "restart" | "restart_nohmi", title: string, message: string) =>
    confirm(
      title,
      message,
      () =>
        void change.run(async (api) => {
          await api.runComputerAction(computer.id, { kind });
          await change.reread();
        }),
    );
  const row = (
    kind: "restart" | "restart_nohmi",
    icon: "refresh" | "power",
    title: string,
    detail: string,
    message: string,
  ) => {
    const busy = !!openAction(computer, kind);
    const failed = !busy && failedLately(computer, kind);
    return (
      (can.includes(kind) || busy) && (
        <PageRow
          leading={<RowTile icon={icon} color={rowTone.ink} />}
          title={title}
          detail={failed ? "It didn’t restart last time" : detail}
          value={busy ? "Restarting…" : undefined}
          disabled={busy || change.pending}
          onPress={() => restart(kind, `${title}?`, message)}
        />
      )
    );
  };
  const clearing = !!openAction(computer, "clear");
  // The same count as the page behind it: an app that is no longer connected isn't one.
  const connected = useConnectedApps().data;
  const levels = connected?.filter(
    ({ id, live }) => live && computer.access.some(({ connectionId }) => connectionId === id),
  ).length;
  return (
    <>
      {computer.on && <SectionTitle title="Do something" />}
      <RowGroup>
        {computer.on && (cleanup || clearing) && (
          <PageRow
            leading={<RowTile icon="trash" color={rowTone.ink} />}
            title={cleanup ? `Clear ${cleanup.label}` : "Clear files"}
            value={clearing ? "Clearing…" : cleanup ? byteWords(cleanup.bytes) : undefined}
            disabled={clearing}
            onPress={() => router.push(`/settings/devices/files?id=${computer.id}` as Href)}
          />
        )}
        {row(
          "restart_nohmi",
          "refresh",
          "Restart nohmi",
          "Down for about a minute",
          "It is down for about a minute.",
        )}
        {row(
          "restart",
          "power",
          `Restart ${theComputer(name)}`,
          computer.reading?.nohmi ? "nohmi goes with it" : "Anything open there closes",
          computer.reading?.nohmi
            ? "nohmi goes with it for a few minutes."
            : "Anything open there closes.",
        )}
        <PageRow
          leading={<RowTile icon="showPassword" color={rowTone.ink} />}
          title="Who can use it"
          value={
            levels === undefined
              ? undefined
              : levels
                ? `${levels} ${levels === 1 ? "app" : "apps"}`
                : "Only you"
          }
          action
          onPress={() => router.push(`/settings/devices/access?id=${computer.id}` as Href)}
        />
      </RowGroup>
    </>
  );
}

function Rename({ computer, onDone }: { computer: Computer; onDone: () => void }) {
  const change = useComputerChange();
  const [draft, setDraft] = useState(computer.name);
  const clean = draft.trim();
  useDirtyDismiss(clean !== computer.name, change.pending);
  return (
    <PhonePage
      footer={
        <>
          <PageButton label="Cancel" disabled={change.pending} onPress={onDone} />
          <PageButton
            primary
            label="Save"
            disabled={!clean || clean === computer.name || change.pending}
            onPress={() =>
              void change
                .run(async (api) =>
                  change.show(await api.updateComputer(computer.id, { name: clean })),
                )
                .then(({ ok }) => ok && onDone())
            }
          />
        </>
      }
    >
      <PageBar title="Rename" back={devicesBack} />
      <PageTitle title="What do you call it?" />
      <RowGroup>
        <Field
          label="Name"
          value={draft}
          onChangeText={setDraft}
          maxLength={40}
          autoFocus
          editable={!change.pending}
        />
      </RowGroup>
    </PhonePage>
  );
}
