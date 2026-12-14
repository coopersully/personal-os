import { router } from "expo-router";
import { useState } from "react";
import { Image, Linking, Text, View } from "react-native";
import aura from "../../../assets/welcome-aura.png";
import orb from "../../../assets/welcome-orb.png";
import { CopyButton } from "../../components/copy-button";
import { SectionNote } from "../../components/forms/section-content";
import { useTheme } from "../../theme";
import { useSettingsAction, useSettingsResource } from "../settings/data";
import { ProviderMark } from "../settings/provider-mark";
import { SettingsActionRow, SettingsDetailRow } from "../settings/settings-row";
import { Action, State, ToggleRow } from "../tasks/ui";
import { SetupIllustration } from "./setup-illustration";
import { SetupRoutine } from "./setup-routine";
import { ReplyIllustration, SetupStep } from "./setup-step";

import { useSetupPoll } from "./use-setup-poll";

const reasons = {
  consent_required: "Check access for your reply routine.",
  disabled: "Choose a routine and enable automatic replies.",
  host_unavailable: "Check the routine’s API trigger and registration.",
  permission_required: "Review Texting access and the agent’s review policy.",
  ready: "Open Agent Chat and say hello.",
};

export function SetupAgent({
  step,
  registeredId,
  onRegistered,
}: {
  step: number;
  registeredId?: string;
  onRegistered?: (id: string) => void;
}) {
  const theme = useTheme();
  const [confirmed, setConfirmed] = useState(false);
  const status = useSettingsResource("setup-chat", (api) => api.getTextingAgentStatus());
  const guide = useSettingsResource(
    "agent-guide",
    (api) => api.getAgentConnectionGuide(),
    step === 2,
  );
  const [review, setReview] = useState(false);
  const [addingConnector, setAddingConnector] = useState(false);
  const registered = status.data?.routines.some((r) => r.id === registeredId) && !status.isError;
  const waitingForSetup =
    (step === 4 && !registered) ||
    (step === 5 && status.data?.enabled === true && !status.data.chatReady);
  const action = useSettingsAction();
  const check = status.refetch;
  useSetupPoll(waitingForSetup, check);
  const current = status.isError ? undefined : status.data;
  const ready = !!current?.chatReady;
  const openClaude = (label: string, url: string) => (
    <SettingsActionRow
      label={label}
      external
      leading={
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: "#b96b4e",
            backgroundColor: "#c9795b",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ProviderMark brand="claude" decorative monochromeTone="dark" size={23} />
        </View>
      }
      onPress={() =>
        void action.run(() => Linking.openURL(url), "Opened the Claude link.", {
          title: "Open Claude",
        })
      }
    />
  );
  return (
    <>
      {(step === 0 || ready) && (
        <View style={{ alignItems: "center", paddingVertical: 30, gap: 12 }}>
          <View accessible={false} style={{ width: 188, height: 188, marginBottom: 8 }}>
            {[aura, orb].map((source, index) => (
              <Image
                key={index === 0 ? "aura" : "orb"}
                accessible={false}
                source={source}
                style={{ width: "100%", height: "100%", position: "absolute" }}
              />
            ))}
          </View>
          <Text
            accessibilityRole="header"
            style={{ color: theme.ink, fontSize: 30, fontWeight: "700", textAlign: "center" }}
          >
            {ready ? "your agent is ready" : "let’s get started"}
          </Text>
          <Text
            style={{
              maxWidth: 330,
              color: theme.secondary,
              fontSize: 17,
              lineHeight: 24,
              textAlign: "center",
            }}
          >
            {ready
              ? "open Agent Chat and say hello to start your conversation."
              : "connect Claude to nohmi on your computer, choose what it can do, then say hello in Agent Chat."}
          </Text>
          {status.isError && <State retry={() => void check()} />}
        </View>
      )}
      {!ready && step > 0 && (
        <SetupStep step={step}>
          {step === 1 && (
            <>
              <SetupIllustration
                source={require("../../../assets/setup/claude-new-routine.png")}
                label="Claude’s new routine form, with the instructions field highlighted."
                ratio={1600 / 1276}
                highlights={[{ top: 21, height: 21 }]}
              />
              <SectionNote>
                Copy the prompt below. Open Claude routines, create a cloud task named “nohmi chat,”
                and paste the prompt into Instructions.
              </SectionNote>
              <CopyButton
                label="Copy reply instructions"
                value={current?.instructions}
                description="Reply instructions copied."
              />
              {openClaude("Open Claude routines", "https://claude.ai/code/routines")}
              {status.isError && <State retry={() => void check()} />}
            </>
          )}
          {step === 2 && (
            <>
              <SetupIllustration
                source={require("../../../assets/setup/claude-new-routine.png")}
                label="The Connectors panel at the bottom of the Claude routine form."
                ratio={1600 / 1276}
                focusBottom
                highlights={[{ top: 85, height: 14 }]}
              />
              <SectionNote>
                Open Connectors and select only nohmi Texting. This lets Claude reply in Agent Chat.
                No phone number is needed.
              </SectionNote>
              <SettingsActionRow
                icon="info"
                label={addingConnector ? "Hide connection help" : "Add nohmi Texting"}
                onPress={() => setAddingConnector(!addingConnector)}
              />
              {addingConnector && (
                <>
                  <SectionNote>
                    In Claude’s connector settings, add a custom connector named nohmi Texting.
                    Paste the address and approve texting access. Return to your task and select
                    nohmi Texting.
                  </SectionNote>
                  {guide.data?.textingMcpUrl ? (
                    <CopyButton
                      label="Copy connector address"
                      value={guide.data.textingMcpUrl}
                      description="Connector address copied."
                    />
                  ) : (
                    <State loading={guide.isPending} retry={() => void guide.refetch()} />
                  )}
                  {openClaude(
                    "Open Claude",
                    "https://claude.ai/customize/connectors?modal=add-custom-connector",
                  )}

                  <SettingsActionRow
                    label="View nohmi setup prompts"
                    icon="note"
                    onPress={() => router.push("/settings/agents/setup")}
                  />
                  {guide.data?.textingMcpUrl &&
                    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(
                      guide.data.textingMcpUrl,
                    ) && (
                      <SectionNote>
                        local preview · Claude needs the address from your hosted nohmi account.
                      </SectionNote>
                    )}
                </>
              )}
            </>
          )}
          {step === 3 && (
            <>
              <SetupIllustration
                source={require("../../../assets/setup/claude-new-routine.png")}
                label="API is the third option under Select a trigger."
                ratio={1600 / 1276}
                focusBottom
                highlights={[{ top: 73.5, height: 9 }]}
              />
              <SectionNote>
                Under Trigger, select API and click Create. This lets nohmi start the task when a
                message arrives.
              </SectionNote>
              <SectionNote>
                Keep Claude’s API token dialog open. You’ll copy the URL and token into nohmi next.
              </SectionNote>
            </>
          )}
          {step === 4 && (
            <>
              {!registered && (
                <SectionNote>
                  From the saved Claude task’s API trigger, copy the URL and paste it below. Then
                  copy the trigger token into the second field. Claude shows the token only once.
                </SectionNote>
              )}
              {!registered && (
                <SetupRoutine
                  onSaved={(id) => {
                    onRegistered?.(id);
                    void check();
                  }}
                />
              )}
              {registered ? (
                <SectionNote>Routine registered. Continue to enable replies.</SectionNote>
              ) : null}
              {status.isError && <State retry={() => void check()} />}
            </>
          )}
          {step === 5 && (
            <>
              <ReplyIllustration message={false} />
              <SectionNote>
                {current?.enabled
                  ? reasons[current.readiness]
                  : "Confirm your Claude settings, then enable automatic replies."}
              </SectionNote>
              {current?.enabled && <SettingsDetailRow label="Automatic replies" value="On" />}
              {current && !current.enabled && current.routines.length > 0 && (
                <>
                  <ToggleRow
                    label="I added the instructions and turned off paid extra usage"
                    value={confirmed}
                    onChange={setConfirmed}
                  />
                  {current.routines
                    .filter((r) => r.id === registeredId)
                    .map((routine) => (
                      <Action
                        key={routine.id}
                        label={`Enable replies with ${routine.label}`}
                        disabled={!confirmed || action.pending}
                        onPress={() =>
                          void action.run(
                            async (api) => {
                              await api.configureTextingAgent({
                                scheduleId: routine.id,
                                subscriptionOnlyConfirmed: confirmed,
                              });
                              await check();
                            },
                            "Automatic replies enabled.",
                            { title: "Enable replies" },
                          )
                        }
                      />
                    ))}
                </>
              )}
              {current?.readiness !== "permission_required" && (
                <SettingsActionRow
                  icon="settings"
                  label={review ? "Hide reply settings" : "Review reply settings"}
                  onPress={() => setReview(!review)}
                />
              )}
              {(review || current?.readiness === "permission_required") && (
                <>
                  <SettingsActionRow
                    icon="agent"
                    label="Review agent access"
                    onPress={() => router.push("/settings/agents/access")}
                  />
                  <SettingsActionRow
                    icon="settings"
                    label="Review reply policy"
                    onPress={() => router.push("/settings/agents/policy")}
                  />
                </>
              )}
              {!current && <State loading={status.isPending} retry={() => void check()} />}
            </>
          )}
        </SetupStep>
      )}
    </>
  );
}
