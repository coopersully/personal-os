import { ApiClientError } from "@personal-os/api-client";
import { useState } from "react";
import { ActivityIndicator, Keyboard, View } from "react-native";
import { Field } from "../../components/forms/form-rows";
import { SectionNote } from "../../components/forms/section-content";
import { radius, spacing, useTheme } from "../../theme";
import { useSettingsAction, useSettingsResource } from "../settings/data";
import { SettingsActionRow } from "../settings/settings-row";
import { routineId } from "./register-reply-routine";
import { useSetupPoll } from "./use-setup-poll";

const unavailableMessage =
  "Routine registration is unavailable on this nohmi server. A server update is required.";

function missingRoute(error: unknown) {
  return error instanceof ApiClientError && error.status === 404;
}

export function SetupRoutine({ onSaved }: { onSaved: (id: string) => void }) {
  const theme = useTheme();
  const inputStyle = {
    borderWidth: 1,
    borderColor: theme.line,
    borderRadius: radius.control,
    backgroundColor: theme.surface,
    paddingHorizontal: spacing.md,
  };
  const action = useSettingsAction();
  const connections = useSettingsResource(
    "texting-agent-connections",
    (api) => api.listTextingAgentConnections(),
    true,
    true,
  );
  const eligible = connections.data ?? [];
  const unavailable = missingRoute(connections.error);
  useSetupPoll(!unavailable && (!eligible.length || connections.isError), connections.refetch);
  const [chosen, setChosen] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [token, setToken] = useState("");
  const connection =
    eligible.length === 1 ? eligible[0]?.id : eligible.find((c) => c.id === chosen)?.id;
  const id = routineId(endpoint);
  const waiting = !eligible.length || connections.isError;
  return (
    <>
      <Field
        label="Trigger URL or routine ID"
        placeholder="Paste the trigger URL"
        value={endpoint}
        onChangeText={setEndpoint}
        editable={!action.pending}
        autoCorrect={false}
        autoCapitalize="none"
        style={inputStyle}
        compact={false}
      />
      <Field
        label="Trigger token"
        placeholder="Paste the one-time token"
        value={token}
        onChangeText={setToken}
        editable={!action.pending}
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="none"
        secureTextEntry
        style={inputStyle}
        compact={false}
      />
      <SettingsActionRow
        label="Test setup"
        disabled={action.pending || !endpoint.trim() || !token.trim()}
        onPress={() => {
          Keyboard.dismiss();
          void action.run(
            async () => {
              if (!id)
                throw new Error("Paste the API trigger URL ending in /fire or its trig_ ID.");
              if (!/^sk-ant-oat01-[A-Za-z0-9_-]{10,500}$/.test(token.trim()))
                throw new Error("Paste the trigger token from the same Claude routine.");
              const result = await connections.refetch();
              if (result.isError) {
                if (missingRoute(result.error)) throw new Error(unavailableMessage);
                throw result.error;
              }
              if (!result.data?.length)
                throw new Error(
                  "Allow texting read, write, and execute in the nohmi connector, then test again.",
                );
            },
            "URL and token formats look right. A texting connection is available.",
            { title: "Test setup" },
          );
        }}
      />
      {unavailable ? (
        <SectionNote>{unavailableMessage}</SectionNote>
      ) : waiting ? (
        <>
          <SectionNote>
            Connect Claude to nohmi with texting read, write, and execute access. You can register
            when nohmi finds the connection.
          </SectionNote>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Looking for connection"
            style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16 }}
          >
            <ActivityIndicator />
            <SectionNote>
              {connections.isError ? "Reconnecting…" : "Looking for connection…"}
            </SectionNote>
          </View>
        </>
      ) : eligible.length === 1 ? (
        <SectionNote>connection · {eligible[0]?.label}</SectionNote>
      ) : (
        eligible.map((c) => (
          <SettingsActionRow
            key={c.id}
            label={c.label}
            icon={chosen === c.id ? "check" : "agent"}
            onPress={() => setChosen(c.id)}
            disabled={action.pending}
          />
        ))
      )}
      <SettingsActionRow
        label="Register routine"
        disabled={action.pending || waiting || !id || !connection || !token.trim()}
        onPress={() => {
          if (!connection) return;
          void action
            .run(
              (api) =>
                api.registerTextingRoutine({
                  connectionId: connection,
                  triggerId: id,
                  token: token.trim(),
                }),
              "Your routine is registered.",
              { title: "Register routine" },
            )
            .then((result) => {
              if (result.ok) {
                Keyboard.dismiss();
                setToken("");
                onSaved(result.value.id);
              }
            });
        }}
      />
    </>
  );
}
