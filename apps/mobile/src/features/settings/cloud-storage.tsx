import {
  type CloudAccount,
  type CloudChange,
  type CloudQuestion,
  type CloudStorage,
  cloudChangeTitle,
  cloudConnectProblemSchema,
  cloudHeadline,
  cloudName,
  cloudProviderNames,
  formatStorage,
} from "@personal-os/domain";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg from "react-native-svg";
import { actionToast } from "../../components/action-toast";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { relativeTime } from "../../components/when";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { RoomPicture, ThingPicture } from "../decisions/decision-pictures";
import { DecisionStack } from "../decisions/decision-stack";
import { PageRow, RowButton, RowGroup, SectionTitle } from "../tasks/page-parts";
import { SkyButton } from "./agents-overview";
import { MarkTile } from "./app-tile";
import { CloudSky, cloudPlaces } from "./cloud-art";
import {
  useAnswerCloud,
  useCloudAlert,
  useCloudChange,
  useCloudRefresh,
  useCloudStorage,
} from "./cloud-data";
import {
  changeLine,
  cloudLine,
  cloudPalettes,
  cloudPartName,
  cloudPrice,
  cloudPriceLong,
  cloudRoomLine,
  cloudShare,
  cloudTone,
  wholeDate,
} from "./cloud-look";
import { useComputerDay } from "./computers-data";
import { LoadState, PageBar, PageButton, PageNote } from "./phone-page";

const base = "/settings/cloud-storage";
export const cloudBack = { label: "Cloud storage", href: base };
const open = (path: string) => () => router.push(path as Href);
export const cloudAccountPath = (id: string) => `${base}/account?id=${id}` as Href;
export const cloudChangePath = (id: string) => `${base}/change?id=${id}` as Href;
/** What nohmi reads at first. Setup and an empty page both say it. */
export const whatCloudReads =
  "nohmi starts with one thing: how full each account is. It sees file names only if you say so.";

const addAction: RowAction = {
  id: "add",
  label: "Add storage",
  icon: "add",
  onPress: open(`${base}/add`),
};
const searchAction: RowAction = {
  id: "search",
  label: "Find a file",
  icon: "search",
  onPress: open(`${base}/files`),
};
export const hasFileNames = (accounts: readonly CloudAccount[]) =>
  accounts.some(({ detail }) => detail === "files");

const problems = {
  cancelled: null,
  expired: "That sign-in took too long. Try again.",
  permission: "nohmi didn’t get the permission it needs. Try again and leave every box ticked.",
  failed: "The sign-in didn’t finish. Try again.",
};
/** Says once why a sign-in elsewhere came back empty. A finished one shows as its account. */
function useSignInResult() {
  const { problem } = useLocalSearchParams<{ problem?: string }>();
  useEffect(() => {
    if (!problem) return;
    const known = cloudConnectProblemSchema.safeParse(problem);
    const message = known.success ? problems[known.data] : problems.failed;
    if (message) actionToast(message).error();
    router.setParams({ problem: undefined });
  }, [problem]);
}

function useCloudHome() {
  const query = useCloudStorage();
  const data = query.data;
  const today = useComputerDay();
  const some = !!data?.accounts.length;
  const said = some ? cloudHeadline(data.accounts, today) : null;
  const tones = data?.accounts.map((account) => cloudTone(account, today)) ?? [];
  const tone = tones.includes("tight") ? "tight" : tones.includes("fog") ? "fog" : "okay";
  const refresh = useCloudRefresh();
  useSignInResult();
  useCloudAlert(query);
  return {
    query,
    refresh,
    data,
    today,
    some,
    title:
      (said && wholeDate(said.title)) ??
      (data ? "Add your cloud storage" : query.isError ? "Cloud storage" : "Checking your storage"),
    detail:
      said?.detail ??
      (data ? "See how full iCloud, Google and Dropbox are, in one place." : undefined),
    palette: cloudPalettes[tone],
    menu: [...(data && hasFileNames(data.accounts) ? [searchAction] : []), addAction],
    drawing: data?.accounts
      .map((account) => `${cloudName(account, data.accounts)}, ${cloudRoomLine(account)}`)
      .join(". "),
  };
}

/** Settings, Cloud storage: every account the person keeps files in, and how full each one is. */
export function CloudStorageScreen() {
  const { state, session } = useAuth();
  if (!state.user) return null;
  const key = `${state.user.id}:${session.epoch()}`;
  return hasPictures ? <Phone key={key} /> : <Desk key={key} />;
}

const sky = { base: 132, height: 222 };

function Phone() {
  const home = useCloudHome();
  const { data, some, today } = home;
  return (
    <View style={{ flex: 1 }}>
      <PageBar title="Cloud storage" menu={home.menu} />
      <PictureScreen
        tabBar={false}
        onRefresh={home.refresh}
        picture={{
          palette: home.palette,
          title: home.title,
          waiting: !data && !home.query.isError,
          detail: home.detail,
          art: some && data && (
            <CloudSky
              accounts={data.accounts}
              today={today}
              width={390}
              base={sky.base}
              largest={1.4}
            />
          ),
          artHeight: some ? sky.height : 40,
          artLabel: home.drawing || undefined,
        }}
      >
        {!data ? (
          <LoadState query={home.query} label="Loading storage" />
        ) : some ? (
          <>
            <CloudQuestions questions={data.questions} accounts={data.accounts} />
            <RowGroup>
              {data.accounts.map((account) => (
                <PageRow
                  key={account.id}
                  leading={<MarkTile brand={account.provider} size={36} />}
                  title={cloudName(account, data.accounts)}
                  detail={cloudLine(account, today)}
                  value={account.cost ? cloudPrice(account.cost) : undefined}
                  accessibilityValue={account.cost ? cloudPriceLong(account.cost) : undefined}
                  onPress={() => router.push(cloudAccountPath(account.id))}
                />
              ))}
            </RowGroup>
            <FindRow data={data} />
            <Lately changes={data.changes} />
          </>
        ) : (
          <Empty />
        )}
      </PictureScreen>
    </View>
  );
}

function FindRow({ data }: { data: CloudStorage }) {
  if (!hasFileNames(data.accounts)) return null;
  return (
    <RowGroup>
      <PageRow
        leading={<RowTile icon="search" color={rowTone.ink} />}
        title={searchAction.label}
        onPress={searchAction.onPress}
      />
    </RowGroup>
  );
}

function Empty() {
  return (
    <>
      <PageNote text={whatCloudReads} />
      <View style={{ alignItems: "flex-end" }}>
        <PageButton primary label={addAction.label} onPress={addAction.onPress} />
      </View>
    </>
  );
}

/** What nohmi or an agent asks about storage, on the same card every other decision uses. */
export function CloudQuestions({
  questions,
  accounts,
}: {
  questions: readonly CloudQuestion[];
  accounts?: readonly CloudAccount[];
}) {
  const answer = useAnswerCloud();
  return (
    <DecisionStack
      decisions={questions.map((question) => cloudCard(question, accounts))}
      decide={(card, side) => answer(card.asked, side)}
    />
  );
}

/** A question about storage as a card. Today shows the same one. */
export const cloudCard = (question: CloudQuestion, accounts: readonly CloudAccount[] = []) => {
  const { batchId, provider } = question;
  const name = cloudProviderNames[provider];
  const account = accounts.find(({ id }) => id === question.accountId);
  return {
    key: `cloud:${batchId ?? `${question.accountId}:${question.kind}`}`,
    workspace: "tasks" as const,
    from: { label: name, icon: "cloud" as const },
    question: question.title,
    reason: question.reason,
    picture:
      account?.usedBytes && account.totalBytes ? (
        <RoomPicture title={name} used={cloudShare(account)} sub={cloudRoomLine(account) ?? ""} />
      ) : (
        <ThingPicture icon="cloud" title={name} />
      ),
    yesLabel: question.yesLabel,
    noLabel: question.noLabel,
    ...(batchId && {
      more: "See the files",
      onMore: () => router.push(cloudChangePath(batchId)),
    }),
    asked: question,
  };
};

/** What happened to files through nohmi. A choice still waiting is on its card instead. */
export function Lately({ changes }: { changes: readonly CloudChange[] }) {
  const change = useCloudChange();
  const past = changes.filter(({ status }) => status !== "asked" && status !== "declined");
  if (!past.length) return null;
  return (
    <>
      <SectionTitle title="Lately" />
      <RowGroup>
        {past.slice(0, 5).map((item) => (
          <PageRow
            key={item.id}
            leading={
              <RowTile
                icon={item.files.every(({ to }) => to === null) ? "trash" : "reply"}
                color={rowTone.gray}
              />
            }
            title={cloudChangeTitle(item)}
            detail={`${changeLine(item)}. ${relativeTime(item.createdAt)}`}
            onPress={() => router.push(cloudChangePath(item.id))}
            trailing={
              item.canUndo && (
                <RowButton
                  label="Undo"
                  accessibilityLabel={`Undo: ${cloudChangeTitle(item)}`}
                  disabled={change.pending}
                  onPress={() => change.undo(item.id)}
                />
              )
            }
          />
        ))}
      </RowGroup>
    </>
  );
}

const side = 28;
/** The same page beside the sidebar: the clouds across the window, then a column for each one. */
function Desk() {
  const t = useTheme();
  const home = useCloudHome();
  const [width, setWidth] = useState(0);
  const { data, palette, some, today } = home;
  const wide = width >= 700;
  const inner = Math.max(0, width - side * 2);
  const { scale } = cloudPlaces(data?.accounts.length ?? 1, inner, 1.8);
  const rest = Math.round(66 * scale) + 20;
  return (
    <Screen edgeToEdge onRefresh={home.refresh}>
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <View
          style={{
            paddingTop: 26,
            paddingBottom: 40,
            paddingHorizontal: side,
            backgroundColor: palette.top,
            experimental_backgroundImage: `linear-gradient(${palette.top}, ${palette.bottom})`,
          }}
        >
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300 }}>
              <Text
                accessibilityRole="header"
                style={{
                  color: palette.ink,
                  fontSize: wide ? 40 : 33,
                  lineHeight: wide ? 44 : 36,
                  fontWeight: "700",
                  letterSpacing: -1,
                }}
              >
                {home.title}
              </Text>
              {home.detail && (
                <Text style={{ color: palette.ink, fontSize: 17, lineHeight: 24, marginTop: 6 }}>
                  {home.detail}
                </Text>
              )}
            </View>
            {data && (
              <View style={{ flexDirection: "row", gap: 10 }}>
                {home.menu.map(({ id, label, onPress }) => (
                  <SkyButton key={id} solid={id === "add"} label={label} onPress={onPress} />
                ))}
              </View>
            )}
          </View>
          {some && data && inner > 0 && (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={home.drawing}
              style={{ marginTop: 18 }}
            >
              <Svg width={inner} height={rest + 54} viewBox={`0 0 ${inner} ${rest + 54}`}>
                <CloudSky
                  accounts={data.accounts}
                  today={today}
                  width={inner}
                  base={rest}
                  largest={1.8}
                />
              </Svg>
            </View>
          )}
        </View>
        <View
          style={{
            marginTop: -26,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            backgroundColor: t.canvas,
            paddingHorizontal: wide ? side : 18,
            paddingVertical: 20,
            gap: 24,
          }}
        >
          {!data ? (
            <LoadState query={home.query} label="Loading storage" />
          ) : some ? (
            <>
              {data.questions.length > 0 && (
                <View style={{ maxWidth: 560, width: "100%" }}>
                  <CloudQuestions questions={data.questions} accounts={data.accounts} />
                </View>
              )}
              <Columns width={inner}>
                {data.accounts.map((account) => (
                  <AccountColumn
                    key={account.id}
                    account={account}
                    name={cloudName(account, data.accounts)}
                    today={today}
                  />
                ))}
              </Columns>
              <View style={{ maxWidth: 680, width: "100%", gap: 12 }}>
                <Lately changes={data.changes} />
              </View>
            </>
          ) : (
            <PageNote text={whatCloudReads} />
          )}
        </View>
      </View>
    </Screen>
  );
}

function Columns({ width, children }: { width: number; children: readonly ReactNode[] }) {
  const across = Math.max(1, Math.min(children.length, 4, Math.floor((width + side) / 300)));
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: side }}>
      {children.map((child, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: the child inside has its own key.
          key={index}
          style={{
            width: across > 1 ? (width - side * (across - 1)) / across - 0.5 : "100%",
            gap: 12,
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const partIcon = { drive: "inbox", other: "fileImage", trash: "trash" } as const;
function AccountColumn({
  account,
  name,
  today,
}: {
  account: CloudAccount;
  name: string;
  today: string;
}) {
  return (
    <>
      <SectionTitle title={name} />
      <RowGroup>
        {account.parts.map((part) => (
          <PageRow
            key={part.kind}
            leading={<RowTile icon={partIcon[part.kind]} color={rowTone.ink} />}
            title={cloudPartName(account, part, account.parts.length === 1)}
            value={formatStorage(part.bytes)}
          />
        ))}
        {account.cost && (
          <PageRow
            leading={<RowTile icon="categoryDollar" color={rowTone.ink} />}
            title="Costs"
            value={cloudPriceLong(account.cost)}
          />
        )}
        <PageRow
          title="Open"
          detail={cloudLine(account, today)}
          onPress={() => router.push(cloudAccountPath(account.id))}
        />
      </RowGroup>
    </>
  );
}
