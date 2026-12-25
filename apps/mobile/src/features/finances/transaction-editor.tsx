import { ApiClientError } from "@personal-os/api-client";
import type { FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { actionToast, confirmWithUndo, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { AppToaster } from "../../components/app-toaster";
import { editorDismissOptions } from "../../components/editor-header";
import { EntityPicker } from "../../components/forms/entity-picker";
import { PaddedSurfaceRows } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace, useFormKeyboardOffset } from "../../components/forms/form-save";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useTheme } from "../../theme";
import { DateField } from "../tasks/date-field";
import { CategoryCreate } from "./category-create";
import { useCategoryIcon } from "./category-look";
import { categoryLabel } from "./category-presentation";
import { CurrentTransaction } from "./current-transaction";
import { useFinance, useFinanceRead } from "./data";
import { ManualCreationGate } from "./manual-creation";
import { appliedTransaction, confirmedRejection, financeUndo } from "./mutations";
import { activeAllocations } from "./splits";
import { TransactionCreateForm } from "./transaction-new";
import { TransactionRefund } from "./transaction-refund";
import { TransactionSplitForm } from "./transaction-splits";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

function TransactionForm({
  record,
  field,
  manualAccount,
  accounts,
}: {
  record: FinanceTransaction;
  field?: string;
  /** Only a manually entered transaction's date can be corrected; a synced date is evidence. */
  manualAccount: boolean;
  /** The read that says which kind of account this is; until it answers, the date is unknown. */
  accounts: ComponentProps<typeof ReadState>["query"];
}) {
  const categoryIcon = useCategoryIcon();
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const keyboardOffset = useFormKeyboardOffset();
  // Keep the original revision with the draft; background refresh never overwrites edits.
  const [snapshot, setSnapshot] = useState(record);
  const newer =
    record.editRevision !== snapshot.editRevision || record.updatedAt !== snapshot.updatedAt;
  const [notes, setNotes] = useState(record.notes ?? "");
  const [category, setCategory] = useState(record.category);
  const [date, setDate] = useState<string | null>(record.date);
  const [edited, setEdited] = useState(false);
  // Sending a category replaces every part with one, so a split is changed only in its editor.
  const parts = activeAllocations(snapshot).length;
  const split = parts > 1;
  const [choosing, setChoosing] = useState(field === "category" && !split);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const lock = useRef(false);
  const active = useRef(true);
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories());
  const close = () =>
    edited && !submitted
      ? Alert.alert("Discard changes?", "Unsaved edits will be lost.", [
          { text: "Keep editing", style: "cancel" },
          { text: "Discard", style: "destructive", onPress: () => router.back() },
        ])
      : router.back();
  async function save() {
    if (lock.current || !edited || submitted || newer) return;
    const noteValue = notes.trim() || null;
    const changedCategory = !split && category !== snapshot.category;
    const changedNotes = noteValue !== snapshot.notes;
    const changedDate = manualAccount && date !== null && date !== snapshot.date;
    if (!changedCategory && !changedNotes && !changedDate) {
      actionToast("No changes to save").info();
      router.back();
      return;
    }
    lock.current = true;
    setPending(true);
    const id = actionToast("Saving transaction…").loading();
    try {
      const result = await api.updateFinanceTransaction(snapshot.id, {
        ...(changedCategory ? { category } : {}),
        ...(changedNotes ? { notes: noteValue } : {}),
        ...(changedDate ? { date } : {}),
        expectedEditRevision: snapshot.editRevision,
        expectedTransactionUpdatedAt: snapshot.updatedAt,
      });
      if (!currentSession() || !active.current || currentOwner.current !== owner) {
        dismissToast(id);
        return;
      }
      const saved = appliedTransaction<FinanceTransaction>(result);
      if (!saved) {
        setSubmitted(true);
        actionToast(
          result && "status" in result && result.status === "needs_input"
            ? "More input needed"
            : "Submitted for review",
        ).info({ id, description: "Your changes have not been applied." });
        return;
      }
      await client.invalidateQueries({ queryKey: ["finances", owner] });
      if (!currentSession() || !active.current || currentOwner.current !== owner) {
        dismissToast(id);
        return;
      }
      // A category write can close reviews or remove a merchant rule. Never undo only part of a save.
      const inverse = {
        ...(changedNotes ? { notes: snapshot.notes } : {}),
        ...(changedDate ? { date: snapshot.date } : {}),
      };
      if (
        changedCategory ||
        !saved.updatedAt ||
        saved.id !== snapshot.id ||
        saved.updatedAt === snapshot.updatedAt ||
        (changedNotes && snapshot.notes !== null && snapshot.notes.trim() !== snapshot.notes)
      )
        actionToast("Transaction updated").success({ id });
      else
        confirmWithUndo(
          "Transaction updated",
          { id },
          {
            current: currentSession,
            revert: () =>
              financeUndo(async () => {
                const back = appliedTransaction<FinanceTransaction>(
                  await api.updateFinanceTransaction(snapshot.id, {
                    ...inverse,
                    expectedTransactionUpdatedAt: saved.updatedAt,
                  }),
                );
                if (!currentSession()) return false;
                void client.invalidateQueries({ queryKey: ["finances", owner] });
                return (
                  back?.id === snapshot.id &&
                  (!changedNotes || back.notes === snapshot.notes) &&
                  (!changedDate || back.date === snapshot.date)
                );
              }),
          },
        );
      router.back();
    } catch (error) {
      if (!currentSession() || !active.current || currentOwner.current !== owner) {
        dismissToast(id);
        return;
      }
      if (error instanceof ApiClientError && error.status === 409)
        void client.invalidateQueries({
          queryKey: ["finances", owner, "transaction", snapshot.id],
        });
      actionToast("Couldn’t save transaction").error({
        id,
        description:
          error instanceof ApiClientError && error.status === 409
            ? "This transaction changed elsewhere. Review the latest details before saving again."
            : confirmedRejection(error)
              ? error.message
              : "Couldn’t confirm the save. Your draft is still here. Check the transaction before retrying.",
      });
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: "Edit transaction",
          gestureEnabled: false,
          ...editorDismissOptions({
            label: edited && !submitted ? "Cancel" : "Close",
            disabled: pending,
            onPress: close,
          }),
        }}
      />
      <FinanceScreen editor title={record.merchant}>
        {newer && !submitted && (
          <CurrentTransaction
            record={record}
            pending={pending}
            accept={() => {
              if ((notes.trim() || null) === snapshot.notes) setNotes(record.notes ?? "");
              if (date === snapshot.date || !manualAccount) setDate(record.date);
              if (category === snapshot.category || activeAllocations(record).length > 1 || split)
                setCategory(record.category);
              setChoosing(false);
              setSnapshot(record);
            }}
          />
        )}
        <Card rows>
          {split ? (
            <FinanceRow
              centered
              title="Category"
              icon="categoryLayers"
              value={`Split in ${parts} parts`}
              accessibilityHint="Edit splits"
              onPress={
                pending || submitted || newer || snapshot.pending
                  ? undefined
                  : () =>
                      router.push({
                        pathname: "/finance-transaction-edit",
                        params: { id: snapshot.id, field: "splits" },
                      })
              }
            />
          ) : (
            <>
              <FinanceRow
                centered
                title="Category"
                icon={categoryIcon(category ?? "Uncategorized")}
                value={categoryLabel(category)}
                valueTone={!category ? "attention" : undefined}
                accessibilityHint={!category ? "Needs your input. Choose a category." : undefined}
                onPress={pending || submitted || newer ? undefined : () => setChoosing(!choosing)}
              />
              {choosing && (
                <ReadState query={categories}>
                  <EntityPicker
                    title="Categories"
                    icon="grid"
                    value={category}
                    options={[
                      { label: "Uncategorized", value: null, icon: categoryIcon("Uncategorized") },
                      ...(categories.data ?? []).map((item) => ({
                        label: categoryLabel(item.name),
                        icon: categoryIcon(item.name),
                        value: item.name,
                      })),
                    ]}
                    onChange={(value) => {
                      if (pending || submitted) return;
                      setCategory(value);
                      setEdited(true);
                    }}
                    onClose={() => setChoosing(false)}
                  />
                </ReadState>
              )}
              {categories.data && (
                <CategoryCreate
                  categories={categories.data}
                  disabled={pending || submitted}
                  onCreated={(created) => {
                    setCategory(created.name);
                    setEdited(true);
                  }}
                />
              )}
            </>
          )}
        </Card>
        {/* A loading or failed account read shows as that, never as a transaction without a date. */}
        <ReadState query={accounts}>
          {manualAccount && (
            <Card rows>
              <PaddedSurfaceRows>
                <SettingsAccentProvider workspace="finances">
                  <DateField
                    label="Date"
                    dateOnly
                    value={date}
                    onChange={(value) => {
                      if (pending || submitted) return;
                      setDate(value ? value.slice(0, 10) : null);
                      setEdited(true);
                    }}
                  />
                </SettingsAccentProvider>
              </PaddedSurfaceRows>
            </Card>
          )}
        </ReadState>
        <Section title="Notes">
          <Card>
            <TextInput
              accessibilityLabel="Notes"
              autoFocus={field === "notes"}
              editable={!pending && !submitted}
              multiline
              maxLength={4000}
              placeholder="Dinner with Maya after the gallery opening."
              placeholderTextColor={t.secondary}
              value={notes}
              onChangeText={(value) => {
                setNotes(value);
                setEdited(true);
              }}
              style={{ minHeight: 100, color: t.ink, fontSize: 16, textAlignVertical: "top" }}
            />
          </Card>
        </Section>
        <Copy secondary>
          {split
            ? "Changes apply to this transaction. Its categories are set by its splits, which keep their assignments."
            : "Changes apply to this transaction."}
        </Copy>
        <View style={{ height: 80 }} />
      </FinanceScreen>
      <FormSaveSpace />
      <FormSave
        workspace="finances"
        keyboardOffset={keyboardOffset}
        disabled={!edited || pending || submitted || newer || (manualAccount && !date)}
        onPress={() => void save()}
      />
    </View>
  );
}
export function FinanceTransactionEditor() {
  const { owner } = useFinance();
  const { id, field, accountId } = useLocalSearchParams<{
    id?: string;
    field?: string;
    accountId?: string;
  }>();
  const query = useFinanceRead(
    ["transaction", id],
    (api) => api.getFinanceTransaction(id as string),
    !!id,
  );
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), !!id);
  const record = query.data?.data;
  const manualAccount =
    !!record &&
    (record.manualEntry === true ||
      accounts.data?.accounts.find((item) => item.id === record.accountId)?.provider === "manual");
  return (
    <View style={{ flex: 1 }}>
      {id ? (
        <ReadState query={query}>
          {query.data?.data ? (
            field === "refund" ? (
              <TransactionRefund key={id} record={query.data.data} />
            ) : field === "splits" ? (
              <TransactionSplitForm
                key={id}
                record={query.data.data}
                readFailed={query.isError || query.isPaused}
              />
            ) : (
              <TransactionForm
                key={`${id}:${query.data.data.accountId}`}
                record={query.data.data}
                field={field}
                manualAccount={manualAccount}
                accounts={accounts}
              />
            )
          ) : null}
        </ReadState>
      ) : (
        <ManualCreationGate>
          <TransactionCreateForm key={owner} accountId={accountId} />
        </ManualCreationGate>
      )}
      <AppToaster editor />
    </View>
  );
}
