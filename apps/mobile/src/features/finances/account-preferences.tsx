import type { FinanceAccount, UpdateFinanceAccountInput } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Actions, formRow, PaddedSurfaceRows } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SettingLabel, SettingValue } from "../../components/settings-row-content";
import { useTheme } from "../../theme";
import { useFinance, useFinanceUndo } from "./data";
import { financeLabel } from "./presentation";

const notice = actionToast("Update account");

export function AccountPreferences({ account }: { account: FinanceAccount }) {
  const undo = useFinanceUndo();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const [joint, setJoint] = useState(false);
  const [share, setShare] = useState(
    account.ownershipShare ? String(Number((account.ownershipShare * 100).toFixed(2))) : "",
  );
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const invalid =
    !share.trim() || !Number.isFinite(Number(share)) || Number(share) <= 0 || Number(share) > 100;
  async function save(fields: Partial<UpdateFinanceAccountInput>) {
    if (!owner || busy.current) return;
    const payload = JSON.stringify({ ...fields, expectedUpdatedAt: account.updatedAt });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    busy.current = true;
    setPending(true);
    const id = notice.loading("Updating account…");
    try {
      const result = await api.updateFinanceAccount(account.id, {
        ...fields,
        expectedUpdatedAt: account.updatedAt,
        idempotencyKey: attempt.current.key,
      });
      if (active.current !== owner) {
        dismissToast(id);
        return;
      }
      if (result.outcome !== "completed") {
        attempt.current = null;
        if (result.outcome === "failed") notice.error(result.communication.headline, { id });
        else notice.info(result.communication.headline, { id });
        void client.invalidateQueries({ queryKey: ["finances", owner] });
        return;
      }
      attempt.current = null;
      setJoint(false);
      notice.success("Account updated", {
        id,
        ...(result.data?.updatedAt &&
          undo(async () => {
            const restored = await api.updateFinanceAccount(account.id, {
              ...("ownershipType" in fields
                ? { ownershipType: account.ownershipType, ownershipShare: account.ownershipShare }
                : { includeInPlanning: account.includeInPlanning }),
              expectedUpdatedAt: result.data.updatedAt,
              idempotencyKey: randomUUID(),
            });
            if (restored.outcome !== "completed") throw new Error(restored.communication.headline);
          })),
      });
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    } catch {
      if (active.current === owner)
        notice.error("Couldn’t confirm the change. Check the account before retrying.", { id });
      else dismissToast(id);
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  }
  return (
    <PaddedSurfaceRows>
      <EnumChoice
        label="Ownership"
        icon="people"
        value={joint ? "joint" : account.ownershipType}
        valueLabel={
          joint
            ? "Joint"
            : account.ownershipType === "joint"
              ? `Joint · ${((account.ownershipShare ?? 0) * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`
              : financeLabel(account.ownershipType)
        }
        valueColor={account.ownershipType === "unknown" ? t.warning : undefined}
        disabled={pending}
        options={[
          { label: "Individual", value: "individual", icon: "people" },
          { label: "Joint", value: "joint", icon: "people" },
        ]}
        onChange={(value) => {
          if (value === "joint") setJoint(true);
          else if (value === "individual") {
            setJoint(false);
            if (account.ownershipType !== "individual")
              void save({ ownershipType: "individual", ownershipShare: 1 });
          }
        }}
      />
      {!joint && account.ownershipType === "joint" && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit ownership share"
          disabled={pending}
          onPress={() => {
            setShare(String(Number(((account.ownershipShare ?? 0) * 100).toFixed(2))));
            setJoint(true);
          }}
          style={({ pressed }) => [formRow, { opacity: pending ? 0.4 : pressed ? 0.6 : 1 }]}
        >
          <Icon name="people" color={t.secondary} size={22} />
          <SettingLabel>Your share</SettingLabel>
          <SettingValue>
            {((account.ownershipShare ?? 0) * 100).toLocaleString(undefined, {
              maximumFractionDigits: 2,
            })}
            %
          </SettingValue>
          <Icon name="chevron" color={t.secondary} size={16} />
        </Pressable>
      )}
      {joint && (
        <SettingsAccentProvider workspace="finances">
          <View style={formRow}>
            <Icon name="people" color={t.secondary} size={22} />
            <SettingLabel>Your share</SettingLabel>
            <TextInput
              accessibilityLabel="Ownership percentage"
              value={share}
              onChangeText={setShare}
              editable={!pending}
              placeholder="50"
              placeholderTextColor={t.secondary}
              keyboardType="decimal-pad"
              style={{
                color: invalid && share ? t.destructive : t.ink,
                fontSize: 17,
                minHeight: 32,
                minWidth: 50,
                padding: 0,
                textAlign: "right",
              }}
            />
            <Text style={{ color: t.ink, fontSize: 17 }}>%</Text>
          </View>
          <Actions>
            <Action
              label="Cancel"
              accessibilityLabel="Cancel ownership change"
              disabled={pending}
              onPress={() => setJoint(false)}
            />
            <Action
              label="Save"
              accessibilityLabel="Save ownership"
              disabled={pending || invalid}
              onPress={() =>
                void save({ ownershipType: "joint", ownershipShare: Number(share) / 100 })
              }
            />
          </Actions>
        </SettingsAccentProvider>
      )}
      <EnumChoice
        label="Planning"
        icon="wallet"
        value={account.includeInPlanning ? "included" : "excluded"}
        disabled={pending}
        options={[
          { label: "Included", value: "included" },
          { label: "Excluded", value: "excluded" },
        ]}
        onChange={(value) => {
          if ((value === "included") !== account.includeInPlanning)
            void save({ includeInPlanning: value === "included" });
        }}
      />
    </PaddedSurfaceRows>
  );
}
