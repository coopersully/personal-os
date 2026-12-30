import { isConflict } from "@personal-os/api-client";
import type {
  FinanceAgentStepOverlay,
  FinanceAgentSteps,
  FinanceAgentStepView,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { Switch, TextInput, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Action, Actions, formRow } from "../../components/forms/form-rows";
import { PaddedSurfaceRows } from "../../components/forms/section-content";
import { RowPressable } from "../../components/row-pressable";
import { SettingsAccentProvider, useSettingsAccent } from "../../components/settings-accent";
import { SettingDetail, SettingLabel } from "../../components/settings-row-content";
import { useSwitchColors } from "../../components/switch-colors";
import { spacing, useTheme } from "../../theme";
import { TextRow } from "./account-editor";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { rejectionReason } from "./mutations";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState } from "./ui";

const TEXT_MAX = 1000;
const TITLE_MAX = 80;
const ADDED_MAX = 5;

/** Keeps only real changes, so an untouched step stays exactly nohmi's wording. */
function tidy(overlay: FinanceAgentStepOverlay): FinanceAgentStepOverlay {
  return {
    defaults: overlay.defaults.filter((step) => !step.enabled || step.text !== null),
    added: overlay.added,
  };
}
function withDefault(
  overlay: FinanceAgentStepOverlay,
  step: FinanceAgentStepView,
  change: { enabled?: boolean; text?: string | null },
): FinanceAgentStepOverlay {
  const current = overlay.defaults.find((entry) => entry.id === step.id);
  const next = {
    id: step.id as FinanceAgentStepOverlay["defaults"][number]["id"],
    enabled: change.enabled ?? current?.enabled ?? true,
    text: change.text === undefined ? (current?.text ?? null) : change.text,
  };
  return tidy({
    defaults: [...overlay.defaults.filter((entry) => entry.id !== step.id), next],
    added: overlay.added,
  });
}
function withAdded(
  overlay: FinanceAgentStepOverlay,
  id: string,
  change: { title?: string; text?: string; enabled?: boolean } | null,
): FinanceAgentStepOverlay {
  return {
    defaults: overlay.defaults,
    added: overlay.added.flatMap((step) =>
      step.id !== id ? [step] : change ? [{ ...step, ...change }] : [],
    ),
  };
}

function detail(step: FinanceAgentStepView) {
  if (step.locked) return "Always on. nohmi keeps this step as written.";
  if (step.kind === "added") return step.enabled ? "Your step" : "Your step · Off";
  if (!step.enabled) return "Off";
  return step.reworded ? "In your words" : undefined;
}

function StepRow({
  step,
  open,
  pending,
  onOpen,
  onToggle,
}: {
  step: FinanceAgentStepView;
  open: boolean;
  pending: boolean;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const switchColors = useSwitchColors(useSettingsAccent());
  const note = detail(step);
  return (
    <View style={formRow}>
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={step.title}
        accessibilityHint={step.locked ? "Shows this step's wording" : "Rewords this step"}
        accessibilityState={{ expanded: open }}
        onPress={onOpen}
        style={{ flex: 1, minWidth: 0, gap: spacing.xs }}
      >
        <SettingLabel style={{ flex: 0 }}>{step.title}</SettingLabel>
        {note && <SettingDetail>{note}</SettingDetail>}
      </RowPressable>
      <Switch
        accessibilityLabel={`${step.title} on`}
        value={step.enabled}
        disabled={step.locked || pending}
        onValueChange={onToggle}
        {...switchColors}
      />
    </View>
  );
}

function Wording({
  label,
  value,
  onChange,
  editable = true,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  editable?: boolean;
}) {
  const t = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      editable={editable}
      multiline
      scrollEnabled={false}
      maxLength={TEXT_MAX}
      placeholder="What should the agent do?"
      placeholderTextColor={t.secondary}
      style={{
        color: editable ? t.ink : t.secondary,
        fontSize: 16,
        minHeight: 88,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        textAlignVertical: "top",
      }}
    />
  );
}

/**
 * The Finance agent's hourly steps. The person turns steps on or off, rewords them in their own
 * words or adds their own; the agent reads the same list through get_finance_agent_steps and
 * receives it in its hourly instructions. Saves are silent; a failure is one Sonner toast.
 */
export function FinanceAgentStepsScreen() {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const query = useFinanceRead(["agent-steps"], (finance) => finance.getFinanceAgentSteps());
  const key = ["finances", owner, "agent-steps"];
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  /** The open row's id, "new" while adding, or null. */
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", text: "" });

  async function save(next: FinanceAgentStepOverlay, after?: () => void) {
    const saved = client.getQueryData<FinanceAgentSteps>(key) ?? query.data;
    if (!saved || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const result = await api.updateFinanceAgentSteps({
        expectedVersion: saved.version,
        overlay: next,
      });
      if (!current()) return;
      client.setQueryData(key, result);
      after?.();
    } catch (error) {
      if (!current()) return;
      const conflict = isConflict(error);
      actionToast("Steps not saved").error(
        conflict
          ? "They changed elsewhere. The latest steps are shown."
          : `Nothing changed.${rejectionReason(error as Error)}`,
      );
      void client.invalidateQueries({ queryKey: key });
    } finally {
      busy.current = false;
      if (current()) setPending(false);
    }
  }

  function openRow(step: FinanceAgentStepView) {
    if (open === step.id) return setOpen(null);
    setOpen(step.id);
    setDraft({ title: step.title, text: step.text });
  }

  const data = query.data;
  const overlay = data?.overlay ?? { defaults: [], added: [] };
  return (
    <FinanceScreen editor={open !== null} title="Finance agent steps">
      <SettingsAccentProvider workspace="finances">
        <Copy secondary>
          What the Finance agent does each hour, in order. Turn a step off, put it in your own words
          or add your own. Your steps guide how it works; they never approve a change or move money.
        </Copy>
        <ReadState query={query}>
          {data && (
            <Card rows>
              <PaddedSurfaceRows>
                {data.steps.map((step) => {
                  const editing = open === step.id;
                  const reworded = draft.text.trim();
                  const changed =
                    step.kind === "added"
                      ? reworded !== step.text || draft.title.trim() !== step.title
                      : reworded !== step.text;
                  return (
                    <View key={step.id}>
                      <StepRow
                        step={step}
                        open={editing}
                        pending={pending}
                        onOpen={() => openRow(step)}
                        onToggle={(enabled) =>
                          void save(
                            step.kind === "added"
                              ? withAdded(overlay, step.id, { enabled })
                              : withDefault(overlay, step, { enabled }),
                          )
                        }
                      />
                      {editing && step.locked && (
                        <Wording
                          label={`${step.title} wording`}
                          value={step.text}
                          editable={false}
                        />
                      )}
                      {editing && !step.locked && (
                        <>
                          {step.kind === "added" && (
                            <TextRow
                              label="Title"
                              value={draft.title}
                              maxLength={TITLE_MAX}
                              editable={!pending}
                              onChangeText={(title) => setDraft((value) => ({ ...value, title }))}
                            />
                          )}
                          <Wording
                            label={`${step.title} wording`}
                            value={draft.text}
                            editable={!pending}
                            onChange={(text) => setDraft((value) => ({ ...value, text }))}
                          />
                          <Actions>
                            {step.kind === "added" && (
                              <Action
                                label="Delete"
                                destructive
                                disabled={pending}
                                onPress={() =>
                                  void save(withAdded(overlay, step.id, null), () => setOpen(null))
                                }
                              />
                            )}
                            {step.kind === "default" && step.reworded && (
                              <Action
                                label="Use nohmi's wording"
                                disabled={pending}
                                onPress={() =>
                                  void save(withDefault(overlay, step, { text: null }), () =>
                                    setOpen(null),
                                  )
                                }
                              />
                            )}
                            <Action
                              label="Cancel"
                              disabled={pending}
                              onPress={() => setOpen(null)}
                            />
                            <Action
                              label="Save"
                              disabled={
                                pending ||
                                !reworded ||
                                (step.kind === "added" && !draft.title.trim()) ||
                                !changed
                              }
                              onPress={() =>
                                void save(
                                  step.kind === "added"
                                    ? withAdded(overlay, step.id, {
                                        title: draft.title.trim(),
                                        text: reworded,
                                      })
                                    : withDefault(overlay, step, {
                                        text: reworded === step.defaultText ? null : reworded,
                                      }),
                                  () => setOpen(null),
                                )
                              }
                            />
                          </Actions>
                        </>
                      )}
                    </View>
                  );
                })}
              </PaddedSurfaceRows>
            </Card>
          )}
          {data && open === "new" && (
            <Card rows>
              <PaddedSurfaceRows>
                <TextRow
                  label="Title"
                  value={draft.title}
                  maxLength={TITLE_MAX}
                  placeholder="Required"
                  editable={!pending}
                  onChangeText={(title) => setDraft((value) => ({ ...value, title }))}
                />
                <Wording
                  label="New step wording"
                  value={draft.text}
                  editable={!pending}
                  onChange={(text) => setDraft((value) => ({ ...value, text }))}
                />
                <Actions>
                  <Action label="Cancel" disabled={pending} onPress={() => setOpen(null)} />
                  <Action
                    label="Add"
                    disabled={pending || !draft.title.trim() || !draft.text.trim()}
                    onPress={() =>
                      void save(
                        {
                          defaults: overlay.defaults,
                          added: [
                            ...overlay.added,
                            {
                              id: randomUUID(),
                              title: draft.title.trim(),
                              text: draft.text.trim(),
                              enabled: true,
                            },
                          ],
                        },
                        () => setOpen(null),
                      )
                    }
                  />
                </Actions>
              </PaddedSurfaceRows>
            </Card>
          )}
          {data && open !== "new" && overlay.added.length < ADDED_MAX && (
            <Card rows>
              <FinanceRow
                title="Add a step"
                icon="add"
                onPress={() => {
                  setOpen("new");
                  setDraft({ title: "", text: "" });
                }}
              />
            </Card>
          )}
        </ReadState>
      </SettingsAccentProvider>
    </FinanceScreen>
  );
}
