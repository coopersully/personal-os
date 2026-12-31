import { type NoteImport, readImport } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { type PropsWithChildren, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { ToggleRow } from "../../components/forms/form-rows";
import { useUnsavedWarning } from "../../components/forms/use-unsaved-warning";
import { GlassButton } from "../../components/glass-button";
import { useWorkspaceHeader } from "../../components/header-page";
import { MeterFill } from "../../components/motion";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useShellTitle } from "../../components/shell-title";
import { ownReason } from "../../lib/plain-reason";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageTitle, RowGroup } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { chooseImport, openImport } from "./import-files";
import { createImporter } from "./import-run";
import { importNow, importTurn, resetImport, tellImport } from "./import-state";
import { openNote, openNotes } from "./open";

export const importAction: RowAction | null = {
  id: "import",
  label: "Import",
  icon: "inbox",
  menuOnly: true,
  onPress: () => openNotes("import"),
};

const many = (count: number, one: string, more = `${one}s`) =>
  count ? [`${count.toLocaleString("en-US")} ${count === 1 ? one : more}`] : [];
const list = (parts: readonly string[]) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
/** What is about to come in, or has: "212 pages, 4 collections and 80 pictures". */
function contents({ pages }: NoteImport, missed = 0) {
  const brought = pages.slice(1);
  const collections = brought.filter(({ kind }) => kind === "collection").length;
  return list([
    ...many(brought.length - collections, "page"),
    ...many(collections, "collection"),
    ...many(
      new Set(brought.flatMap(({ pictures }) => pictures.map(({ path }) => path))).size - missed,
      "picture",
    ),
  ]);
}
const some = (names: readonly string[]) =>
  list([...names.slice(0, 5), ...many(Math.max(names.length - 5, 0), "other")]);

/** Brings pages in from Notion or from a folder of Markdown. */
export function ImportPage() {
  const t = useTheme();
  const titled = useShellTitle();
  const client = useQueryClient();
  const { session } = useAuth();
  const now = useSyncExternalStore(importNow.subscribe, importNow.get, importNow.get);
  const [problem, setProblem] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  useWorkspaceHeader({ menu: [] });
  useUnsavedWarning(now.at === "running");

  const choose = async (folder: boolean) => {
    setProblem(null);
    const files = await chooseImport(folder);
    if (!files.length) return;
    const alive = importTurn();
    tellImport({ at: "reading" });
    try {
      const opened = await openImport(files);
      const day = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const plan = readImport(opened.files, randomUUID, {
        id: randomUUID(),
        title: `Import, ${day}`,
      });
      if (!alive()) return;
      if (plan.pages.length < 2)
        throw new Error("There are no pages in that. In Notion, export as Markdown & CSV.");
      const run = createImporter({
        api: session.api(),
        picture: opened.picture,
        newId: randomUUID,
        alive,
        tell: (next) => {
          tellImport(next);
          if (next.at === "done" || next.at === "stopped")
            void client.invalidateQueries({ queryKey: ["notes"] });
        },
      });
      tellImport({ at: "ready", plan, go: (hidden) => void run(plan, hidden) });
    } catch (error) {
      if (!alive()) return;
      tellImport({ at: "idle" });
      setProblem(ownReason(error));
    }
  };
  const words = { color: t.secondary, fontSize: 16, lineHeight: 24 } as const;
  const line = (text: string) => (
    <Text key={text} style={words}>
      {text}
    </Text>
  );
  const body = () => {
    switch (now.at) {
      case "idle":
      case "reading":
        return (
          <>
            {line(
              "Bring in your pages from Notion, or a folder of Markdown such as an Obsidian vault.",
            )}
            {line(
              "In Notion, open Settings and export everything as Markdown & CSV. Then choose the file it gives you.",
            )}
            {problem && (
              <Text accessibilityRole="alert" style={[words, { color: t.destructive }]}>
                {problem}
              </Text>
            )}
            <Buttons>
              <Action
                label="Choose folder"
                disabled={now.at === "reading"}
                onPress={() => void choose(true)}
              />
              <GlassButton
                label={now.at === "reading" ? "Reading…" : "Choose file"}
                size="floating"
                disabled={now.at === "reading"}
                onPress={() => void choose(false)}
              />
            </Buttons>
          </>
        );
      case "ready":
        return (
          <>
            <Lead>{contents(now.plan)}</Lead>
            {line(
              `They go in one new page, ${now.plan.pages[0]?.title}. Move them from there as you like.`,
            )}
            {now.plan.leftOut.length > 0 &&
              line(`Notes can’t keep these files, so they stay behind: ${some(now.plan.leftOut)}.`)}
            <RowGroup>
              <ToggleRow label="Let agents read them" value={shared} onChange={setShared} />
            </RowGroup>
            <Buttons>
              <Action label="Cancel" onPress={resetImport} />
              <GlassButton label="Import" size="floating" onPress={() => now.go(!shared)} />
            </Buttons>
          </>
        );
      case "running":
      case "stopped": {
        const all = now.plan.pages.length;
        return (
          <>
            <Lead>
              {`${now.done.toLocaleString("en-US")} of ${all.toLocaleString("en-US")} pages`}
            </Lead>
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Pages brought in"
              accessibilityValue={{ min: 0, max: all, now: now.done }}
              style={{ height: 6, borderRadius: 3, backgroundColor: t.line, overflow: "hidden" }}
            >
              <MeterFill
                percent={(now.done / all) * 100}
                style={{ height: 6, borderRadius: 3, backgroundColor: t.ink }}
              />
            </View>
            {now.at === "running" ? (
              line("You can go on using nohmi. Keep this window open until it’s done.")
            ) : (
              <>
                <Text accessibilityRole="alert" style={[words, { color: t.destructive }]}>
                  {`It stopped. ${now.reason}`}
                </Text>
                <Buttons>
                  <Action label="Leave it there" onPress={resetImport} />
                  <GlassButton label="Continue" size="floating" onPress={now.go} />
                </Buttons>
              </>
            )}
          </>
        );
      }
      case "done": {
        const top = now.plan.pages[0] as NoteImport["pages"][number];
        const { pages, fields, pictures, noRoom } = now.missed;
        return (
          <>
            <Lead>{`${contents(now.plan, pictures + noRoom)} came in`}</Lead>
            {pages.length > 0 &&
              line(
                `Notes couldn’t take the words of these, so only the title came: ${some(pages)}.`,
              )}
            {fields.length > 0 &&
              line(`These came without what was in their fields: ${some(fields)}.`)}
            {pictures > 0 && line(`${many(pictures, "picture")[0]} couldn’t be read.`)}
            {noRoom > 0 &&
              line(
                `Notes had no room for ${many(noRoom, "picture")[0]}. Delete pages with pictures from Trash to make some.`,
              )}
            <Buttons>
              <Action label="Import more" onPress={resetImport} />
              <GlassButton
                label="Open them"
                size="floating"
                onPress={() => {
                  resetImport();
                  openNote(top.id);
                }}
              />
            </Buttons>
          </>
        );
      }
    }
  };
  return (
    <Screen chrome tabBar contentMaxWidth={620}>
      <SettingsAccentProvider workspace="notes">
        <View style={{ gap: 16 }}>
          {!titled && <PageTitle title="Import" />}
          {body()}
        </View>
      </SettingsAccentProvider>
    </Screen>
  );
}
function Lead({ children }: { children: string }) {
  const t = useTheme();
  return <Text style={{ color: t.ink, fontSize: 22, fontWeight: "600" }}>{children}</Text>;
}
/** The one that goes on is last, at the bottom right. */
const Buttons = ({ children }: PropsWithChildren) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: 24,
      marginTop: 8,
    }}
  >
    {children}
  </View>
);
