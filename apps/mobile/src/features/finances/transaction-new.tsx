import type { FinanceCategory } from "@personal-os/domain";
import { dateIn } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { editorDismissOptions } from "../../components/editor-header";
import { EntityPicker } from "../../components/forms/entity-picker";
import { EnumChoice } from "../../components/forms/enum-choice";
import { PaddedSurfaceRows } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { useKeepEdits } from "../../components/forms/use-keep-edits";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { byDisplayName } from "../../lib/display-order";
import { useMounted } from "../../lib/use-mounted";
import { useTheme } from "../../theme";
import { DateField } from "../tasks/date-field";
import { TextRow } from "./account-editor";
import { CategoryCreate } from "./category-create";
import { useCategoryIcon } from "./category-look";
import { categoryLabel } from "./category-presentation";
import { type CreationChoice, useFinanceCreation } from "./creation-intent";
import { useFinance, useFinanceRead } from "./data";
import { useManualCreation } from "./manual-creation";
import { parseAmount } from "./mutations";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

const directions = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
] as const;

/** Adds a transaction a person records themselves, to an account they maintain themselves. */
export function TransactionCreateForm({ accountId: preset }: { accountId?: string }) {
  const categoryIcon = useCategoryIcon();
  const { canAddAccount } = useManualCreation();
  const { owner, timezone } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories());
  // The server removes a transaction only from a manual account, so only those can receive one.
  const manual = accounts.data?.accounts.filter((item) => item.provider === "manual") ?? [];
  const [merchant, setMerchant] = useState("");
  const [amountText, setAmountText] = useState("");
  const [direction, setDirection] = useState<"expense" | "income">("expense");
  const [date, setDate] = useState<string | null>(() => (timezone ? dateIn(timezone) : null));
  const [chosenAccount, setChosenAccount] = useState<string | null>(preset ?? null);
  const [category, setCategory] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [edited, setEdited] = useState(false);
  const [pending, setPending] = useState(false);
  const creation = useFinanceCreation();
  const previous = creation.previous;
  const { submitted, uncertain: unconfirmed } = creation;
  const lock = useRef(false);
  const latestSave = useRef<(choice: CreationChoice) => void>(() => {});
  const active = useMounted();
  const edit = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setEdited(true);
    };
  };
  // A lone manual account is the only possible answer; with several the person chooses.
  const accountId =
    manual.find((item) => item.id === chosenAccount)?.id ??
    (manual.length === 1 ? manual[0]?.id : undefined);
  const amount = parseAmount(amountText);
  const invalidAmount = !!amountText.trim() && amount === undefined;
  const invalid = !merchant.trim() || amount === undefined || !date || !accountId;
  const locked = pending || submitted;
  useKeepEdits(edited && !locked);
  const refresh = () => client.invalidateQueries({ queryKey: ["finances", owner] });
  const close = () => {
    if (!edited || submitted) return router.back();
    // An unconfirmed add may be in the ledger: never say it was not added, and re-read on the way out.
    if (unconfirmed.current)
      return Alert.alert(
        "Leave this transaction?",
        "The last attempt may already have added it. Check Transactions before adding it again.",
        [
          { text: "Keep editing", style: "cancel" },
          {
            text: "Leave",
            style: "destructive",
            onPress: () => {
              void refresh();
              router.back();
            },
          },
        ],
      );
    Alert.alert("Discard this transaction?", "It has not been added.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => router.back() },
    ]);
  };

  async function save(choice?: CreationChoice) {
    if (
      !creation.canStart(choice) ||
      lock.current ||
      !edited ||
      submitted ||
      amount === undefined ||
      !date ||
      !accountId ||
      !merchant.trim()
    )
      return;
    const input = {
      accountId,
      amount,
      date,
      direction,
      merchant: merchant.trim(),
      category,
      categoryConfidence: null,
      notes: notes.trim() || null,
    };
    lock.current = true;
    setPending(true);
    const id = actionToast("Adding transaction…").loading(
      choice ? { id: choice.toastId, action: undefined } : undefined,
    );
    try {
      await creation.save(
        { kind: "transaction", input },
        id,
        (next) => latestSave.current(next),
        choice,
      );
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  // The toast's action outlives this render; it must add the draft as it is when pressed.
  latestSave.current = save;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          // The page heading below names the screen; the bar carries only dismissal.
          title: "",
          gestureEnabled: false,
          ...editorDismissOptions({
            label: edited && !submitted ? "Cancel" : "Close",
            disabled: pending,
            onPress: close,
          }),
        }}
      />
      <FinanceScreen editor title="Add transaction">
        {previous && (
          <FinanceRow
            title="Review earlier transaction"
            onPress={() =>
              router.push({ pathname: "/finance-transaction", params: { id: previous } })
            }
          />
        )}
        <ReadState query={accounts}>
          {manual.length === 0 ? (
            <>
              <Card>
                <Copy>
                  A transaction you add yourself belongs to a manual account. Add one first.
                </Copy>
              </Card>
              {canAddAccount && (
                <Card rows>
                  <FinanceRow
                    centered
                    title="Add a manual account"
                    icon="add"
                    onPress={() => router.push("/finance-account-edit")}
                  />
                </Card>
              )}
            </>
          ) : (
            <>
              <Card rows>
                <PaddedSurfaceRows>
                  <TextRow
                    label="Merchant"
                    value={merchant}
                    onChangeText={edit(setMerchant)}
                    editable={!locked}
                    maxLength={240}
                    placeholder="Required"
                  />
                  <TextRow
                    label="Amount"
                    value={amountText}
                    onChangeText={edit(setAmountText)}
                    editable={!locked}
                    correction={
                      invalidAmount ? "Enter an amount above zero, such as 12.50." : undefined
                    }
                    keyboardType="decimal-pad"
                    placeholder="Required"
                  />
                  <EnumChoice
                    label="Type"
                    pair
                    value={direction}
                    disabled={locked}
                    options={directions}
                    onChange={(value) => edit(setDirection)(value as "expense" | "income")}
                  />
                  <EnumChoice
                    label="Account"
                    value={accountId ?? null}
                    valueLabel={accountId ? undefined : "Choose"}
                    disabled={locked || manual.length === 1}
                    options={byDisplayName(manual, (item) => item.name).map((item) => ({
                      value: item.id,
                      label: item.name,
                    }))}
                    onChange={edit(setChosenAccount)}
                  />
                  <SettingsAccentProvider workspace="finances">
                    <DateField
                      label="Date"
                      dateOnly
                      value={date}
                      onChange={(value) => {
                        if (!locked) edit(setDate)(value ? value.slice(0, 10) : null);
                      }}
                    />
                  </SettingsAccentProvider>
                </PaddedSurfaceRows>
              </Card>
              <Card rows>
                <FinanceRow
                  centered
                  title="Category"
                  icon={categoryIcon(category ?? "Uncategorized")}
                  value={category ? categoryLabel(category) : "Chosen by nohmi"}
                  onPress={locked ? undefined : () => setChoosing(true)}
                />
                {choosing && (
                  <ReadState query={categories}>
                    <EntityPicker
                      title="Categories"
                      icon="grid"
                      value={category}
                      options={[
                        { label: "Chosen by nohmi", value: null, icon: categoryIcon("Category") },
                        ...(categories.data ?? []).map((item) => ({
                          label: categoryLabel(item.name),
                          icon: categoryIcon(item.name),
                          value: item.name,
                        })),
                      ]}
                      onChange={(value) => {
                        if (!locked) edit(setCategory)(value);
                      }}
                      onClose={() => setChoosing(false)}
                    />
                  </ReadState>
                )}
                {categories.data && (
                  <CategoryCreate
                    categories={categories.data}
                    disabled={locked}
                    onCreated={(created: FinanceCategory) => edit(setCategory)(created.name)}
                  />
                )}
              </Card>
              <Section title="Notes">
                <Card>
                  <TextInput
                    accessibilityLabel="Notes"
                    editable={!locked}
                    multiline
                    maxLength={4000}
                    placeholder="Optional"
                    placeholderTextColor={t.secondary}
                    value={notes}
                    onChangeText={edit(setNotes)}
                    style={{ minHeight: 100, color: t.ink, fontSize: 16, textAlignVertical: "top" }}
                  />
                </Card>
              </Section>
              {!timezone && <Copy>Set your account timezone in Settings to choose the date.</Copy>}
              <Copy secondary>
                Merchant, Amount, Account and Date are required. Leave Category to nohmi and it
                chooses one from the merchant.
              </Copy>
            </>
          )}
        </ReadState>
        <View style={{ height: 80 }} />
      </FinanceScreen>
      <FormSaveSpace />
      <FormSave
        workspace="finances"
        label="Add transaction"
        disabled={!edited || locked || invalid}
        onPress={() => void save()}
      />
    </View>
  );
}
