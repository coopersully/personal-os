import { aboutComputer, byteWords, type Computer, roomSentence } from "@personal-os/domain";
import { View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { relativeTime, shortDate } from "../../components/when";
import { PageRow, RowGroup } from "../tasks/page-parts";
import { openAction, useComputerChange, useComputerDay } from "./computers-data";
import { computerVitals, longDay, updatesWords } from "./computers-look";
import { PageButton, PageNote } from "./phone-page";

type Fact = {
  icon: IconName;
  title: string;
  value: string | null | undefined;
  detail?: string | null | undefined;
};

export function FactRows({ facts }: { facts: readonly Fact[] }) {
  const known = facts.filter(({ value }) => !!value);
  if (!known.length) return null;
  return (
    <RowGroup>
      {known.map(({ icon, title, value, detail }) => (
        <PageRow
          key={title}
          leading={<RowTile icon={icon} color={rowTone.ink} />}
          title={title}
          value={value ?? undefined}
          {...(detail && { detail })}
        />
      ))}
    </RowGroup>
  );
}

/** When a number is old, the row says from when. */
const from = ({ on, lastSeenAt }: Computer) =>
  !on && lastSeenAt ? `On ${longDay(lastSeenAt)}` : undefined;

export function storageFact(computer: Computer, today: string): Fact {
  const { room } = computer;
  return {
    icon: "drive",
    title: "Storage",
    value: room && `${byteWords(room.freeBytes)} free`,
    detail:
      from(computer) ?? (room?.low || room?.fullOn ? roomSentence(computer, today) : undefined),
  };
}
export function nowFacts(computer: Computer): Fact[] {
  const vitals = computerVitals(computer);
  if (!computer.on || !vitals) return [];
  return [
    { icon: "processor", title: "Processor", value: vitals.processor },
    {
      icon: "categoryLayers",
      title: "Memory",
      value: vitals.memory,
      detail: vitals.memoryNote,
    },
    { icon: "heat", title: "Temperature", value: vitals.heat },
    { icon: "bolt", title: "Battery", value: vitals.battery, detail: vitals.batteryNote },
    { icon: "clock", title: "Running for", value: vitals.uptime },
  ];
}
const updateFact = (computer: Computer): Fact => ({
  icon: "refresh",
  title: computer.platform === "macos" ? "macOS update" : "Windows update",
  value: updatesWords(computer.reading?.updates ?? null),
  detail: from(computer),
});
const backupFact = ({ reading }: Computer): Fact => ({
  icon: "history",
  title: "nohmi’s backup",
  value:
    reading?.nohmi && (reading.nohmi.backupAt ? relativeTime(reading.nohmi.backupAt) : "None yet"),
});
export function safetyFacts(computer: Computer): Fact[] {
  const copy = computer.reading?.copy;
  return [
    backupFact(computer),
    updateFact(computer),
    {
      icon: "drive",
      title: computer.platform === "macos" ? "Copy of this Mac" : "Copy of this PC",
      value: copy && (copy.lastAt ? shortDate(copy.lastAt) : copy.set ? "Set up" : "None yet"),
      detail: from(computer),
    },
  ];
}

/** The few numbers worth seeing without opening a computer. */
export function DeviceFacts({ computer }: { computer: Computer }) {
  const today = useComputerDay();
  const now = nowFacts(computer).filter(({ title }) =>
    ["Processor", "Memory", "Battery"].includes(title),
  );
  return (
    <FactRows
      facts={
        computer.on
          ? [storageFact(computer, today), ...now, backupFact(computer)]
          : [storageFact(computer, today), updateFact(computer)]
      }
    />
  );
}

/** Why a computer that is off can or can't be woken, in one sentence. */
export const wakeNote = ({ can, wokenBy }: Computer) =>
  can.includes("wake") && wokenBy
    ? `${aboutComputer(wokenBy)} sends the wake-up over your home network. It works when this one is asleep, not when it’s shut down.`
    : "nohmi can’t wake it yet. That needs a computer that stays on at the same place, such as a Mac Mini.";

export function DeviceWake({ computer }: { computer: Computer }) {
  return (
    <>
      <PageNote text={wakeNote(computer)} />
      <View style={{ alignItems: "flex-end" }}>
        <WakeButton computer={computer} />
      </View>
    </>
  );
}

export const canWake = (computer: Computer) =>
  computer.can.includes("wake") || !!openAction(computer, "wake");

/** "Waking…" until the computer itself answers, or the wake-up runs out of time. */
export function WakeButton({
  computer,
  label = "Wake it up",
}: {
  computer: Computer;
  label?: string;
}) {
  const change = useComputerChange();
  if (!canWake(computer)) return null;
  const waking = !!openAction(computer, "wake");
  return (
    <PageButton
      primary
      label={waking ? "Waking…" : label}
      disabled={waking || change.pending}
      onPress={() =>
        change.run(async (api) => {
          await api.runComputerAction(computer.id, { kind: "wake" });
          await change.reread();
        })
      }
    />
  );
}
