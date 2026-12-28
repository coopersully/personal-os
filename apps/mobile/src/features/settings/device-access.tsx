import {
  type Computer,
  type ComputerAccessLevel,
  type ConnectedApp,
  theComputer,
  wordList,
} from "@personal-os/domain";
import { useState } from "react";
import { Text, View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useTheme } from "../../theme";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { LevelPicker } from "./access-row";
import { AppTile } from "./app-tile";
import { useComputerChange } from "./computers-data";
import { useOneComputer } from "./device";
import { devicePath } from "./devices";
import { useConnectedApps } from "./overview-data";
import { LoadState, PageBar, PageNote, PhonePage } from "./phone-page";

const levels = [
  { value: "off", label: "Off" },
  { value: "look", label: "Look" },
  { value: "run", label: "Run" },
] as const satisfies readonly { value: ComputerAccessLevel; label: string }[];

/** Who can run things there, as a sentence. */
export function whoCanUse(
  name: string,
  apps: readonly { name: string; level: ComputerAccessLevel }[],
) {
  const it = theComputer(name);
  const named = (level: ComputerAccessLevel) => [
    ...new Set(apps.filter((app) => app.level === level).map((app) => app.name)),
  ];
  const run = named("run");
  const look = named("look");
  if (run.length) return `${wordList(run)} can run things on ${it}`;
  if (look.length) return `${wordList(look)} can look at ${it}`;
  return `Only you can use ${it}`;
}

export function DeviceAccessScreen() {
  const { computer, instead, key } = useOneComputer();
  return computer ? <Access key={key} computer={computer} /> : instead;
}

function Access({ computer }: { computer: Computer }) {
  const connected = useConnectedApps();
  const apps = (connected.data ?? []).filter(({ live }) => live);
  const levelOf = (app: ConnectedApp): ComputerAccessLevel =>
    computer.access.find(({ connectionId }) => connectionId === app.id)?.level ?? "off";
  return (
    <PhonePage refreshScope={["settings"]}>
      <PageBar
        title="Who can use it"
        back={{ label: computer.name, href: devicePath(computer.id) as string }}
      />
      <PageTitle
        title={
          connected.data
            ? whoCanUse(
                computer.name,
                apps.map((app) => ({ name: app.name, level: levelOf(app) })),
              )
            : `Who can use ${theComputer(computer.name)}`
        }
      />
      {!connected.data ? (
        <LoadState query={connected} label="Loading apps" />
      ) : apps.length ? (
        <RowGroup>
          {apps.map((app) => (
            <AppLevel key={app.id} app={app} computer={computer} value={levelOf(app)} />
          ))}
        </RowGroup>
      ) : (
        <PageNote text="No app is connected. Connect one under Agents and it shows up here, off until you say so." />
      )}
      <SectionTitle title="They just do it" />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="showPassword" color={rowTone.ink} />}
          title="Check vitals and storage"
          detail="With Look or Run"
        />
        <PageRow
          leading={<RowTile icon="power" color={rowTone.ink} />}
          title="Wake it up"
          detail="With Run"
        />
      </RowGroup>
      <SectionTitle title="They ask first" />
      <RowGroup>
        <PageRow leading={<RowTile icon="trash" color={rowTone.ink} />} title="Delete anything" />
        <PageRow leading={<RowTile icon="refresh" color={rowTone.ink} />} title="Restart it" />
      </RowGroup>
      <PageNote text="An app reaches it only when you turn it on here. No app gets a terminal through nohmi." />
    </PhonePage>
  );
}

function AppLevel({
  app,
  computer,
  value,
}: {
  app: ConnectedApp;
  computer: Computer;
  value: ComputerAccessLevel;
}) {
  const t = useTheme();
  const change = useComputerChange();
  // The choice shows at once and gives way to the saved one, or to the old one if it failed.
  const [choice, setChoice] = useState<ComputerAccessLevel | null>(null);
  const shown = choice ?? value;
  const save = async (level: ComputerAccessLevel) => {
    if (level === shown) return;
    setChoice(level);
    await change.run(async (api) =>
      change.showAccess(
        await api.setComputerAccess(computer.id, { connectionId: app.id, level }),
        computer.id,
        app.id,
      ),
    );
    setChoice(null);
  };
  return (
    <View
      style={{
        minHeight: 61,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}
    >
      <AppTile app={app} size={36} />
      <Text
        maxFontSizeMultiplier={1.8}
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 72,
          color: t.ink,
          fontSize: 16,
          fontWeight: "500",
        }}
      >
        {app.name}
      </Text>
      <LevelPicker
        label={app.name}
        levels={levels}
        value={shown}
        color={t.ink}
        disabled={change.pending}
        onChange={(level) => void save(level)}
      />
    </View>
  );
}
