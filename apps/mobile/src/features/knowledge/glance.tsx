import type { KnowledgeRecord, KnowledgeUsageSummary } from "@personal-os/domain";
import { type PropsWithChildren, useCallback } from "react";
import { Pressable, Text, View } from "react-native";
import { FootButton, FootButtons } from "../../components/forms/foot-buttons";
import { rowTone } from "../../components/forms/row-look";
import { useTheme } from "../../theme";
import { PageRow, PageTitle, Patch, RowGroup } from "../tasks/page-parts";
import { type MemoryAccess, type MemoryApi, readMemory, useMemoryResource } from "./authority";
import { MemoryText } from "./controls";
import { memoryAge, memoryLabel, memorySource, memoryStatus } from "./presentation";

const joined = (parts: readonly (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" · ");

/** How sure nohmi is of a memory, in words. */
function certainty(record: KnowledgeRecord) {
  if (record.status === "disputed")
    return { title: "This may be wrong", detail: "It was disputed. You decide.", known: false };
  if (record.status === "proposed")
    return { title: "An agent suggested this", detail: "It isn’t in use yet", known: false };
  if (record.lastConfirmedAt)
    return {
      title: "You confirmed this",
      detail: memoryAge(record.lastConfirmedAt).replace(/^./, (letter) => letter.toUpperCase()),
      known: true,
    };
  if (record.ownerHeld) return { title: "You said this", detail: "nohmi won’t ask", known: true };
  return {
    title: record.origin === "stated" ? "An agent wrote this down" : "nohmi guessed this",
    detail: "You haven’t confirmed it",
    known: false,
  };
}

function usageLine({ lastAppliedAt, purposes30d }: KnowledgeUsageSummary) {
  return joined([
    lastAppliedAt && `Last ${memoryAge(lastAppliedAt)}`,
    purposes30d.length > 0 && `For ${purposes30d.map(memoryLabel).join(", ").toLowerCase()}`,
  ]);
}

/** One memory on iPhone: what it says, where it came from, how sure nohmi is and what it's for. */
export function MemoryGlance({
  api,
  access,
  record,
  statement,
  open,
  disabled,
  onForget,
  children,
}: PropsWithChildren<{
  api: MemoryApi;
  access: MemoryAccess;
  record: KnowledgeRecord;
  statement: string;
  open: (id: string) => void;
  disabled: boolean;
  onForget: (() => void) | undefined;
}>) {
  const t = useTheme();
  const { id } = record;
  const load = useCallback(
    (signal: AbortSignal) => readMemory(access, signal, () => api.getKnowledgeUsage(id)),
    [access, api, id],
  );
  // The rest of the page stands without it, so a failed read only leaves this row out.
  const usage = useMemoryResource(load).value;
  const source = memorySource(record, statement);
  const sure = certainty(record);
  const status = memoryStatus(record);
  const { workspace } = record.scope;
  const from = source.memoryId;
  return (
    <>
      <View style={{ gap: 6 }}>
        <PageTitle title={statement} />
        {!!status && <MemoryText>{status}</MemoryText>}
      </View>
      <RowGroup>
        <PageRow
          title={source.title}
          detail={joined([source.detail, `Added ${memoryAge(record.createdAt)}`])}
          leading={<Patch icon={source.icon} color={rowTone.night} />}
          {...(from && { value: "Open", action: true, disabled, onPress: () => open(from) })}
        />
        <PageRow
          title={sure.title}
          detail={sure.detail}
          leading={
            <Patch
              icon={sure.known ? "check" : "categoryCircleHelp"}
              color={sure.known ? rowTone.done : rowTone.gray}
            />
          }
        />
        {usage && (
          <PageRow
            title={
              usage.appliedLifetime
                ? `Used ${usage.appliedLifetime} ${usage.appliedLifetime === 1 ? "time" : "times"}`
                : "Not used yet"
            }
            detail={
              usage.appliedLifetime
                ? usageLine(usage)
                : record.agentAccess === "blocked"
                  ? "Agents can’t see it"
                  : "No agent has needed it"
            }
            leading={
              <Patch icon={workspace ?? "agent"} color={workspace ? t[workspace] : rowTone.gray} />
            }
          />
        )}
      </RowGroup>
      {children}
      {onForget && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Forget this"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onForget}
          style={({ pressed }) => ({
            minHeight: 44,
            paddingHorizontal: 16,
            alignSelf: "center",
            justifyContent: "center",
            opacity: disabled || pressed ? 0.6 : 1,
          })}
        >
          <Text style={{ color: t.secondary, fontSize: 16 }}>Forget this</Text>
        </Pressable>
      )}
    </>
  );
}

/** The two answers a memory asks for. Neither shows for one that can't take it. */
export function MemoryFoot({
  disabled,
  onCorrect,
  onConfirm,
}: {
  disabled: boolean;
  onCorrect: (() => void) | undefined;
  onConfirm: (() => void) | undefined;
}) {
  const t = useTheme();
  return (
    <FootButtons>
      {onCorrect && <FootButton label="Correct it" disabled={disabled} onPress={onCorrect} />}
      {onConfirm && (
        <FootButton
          label="That’s right"
          color={t.ink}
          ink={t.canvas}
          disabled={disabled}
          onPress={onConfirm}
        />
      )}
    </FootButtons>
  );
}
