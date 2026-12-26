import {
  type CloudAccount,
  type CloudStorage,
  cloudDate,
  cloudName,
  cloudProviderNames,
  cloudStaleSince,
  formatStorage,
  icloudPlans,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type Href, Redirect, router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import Svg from "react-native-svg";
import { EnumChoice } from "../../components/forms/enum-choice";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { MeterFill } from "../../components/motion";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { relativeTime } from "../../components/when";
import { useShownInterval } from "../../navigation/shown";
import { tabular, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, RowGroup, SectionTitle } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { CloudShape } from "./cloud-art";
import { useCloudAlert, useCloudChange, useCloudRefresh, useCloudStorage } from "./cloud-data";
import { CloudFileRow, namesMs } from "./cloud-files";
import {
  cloudHill,
  cloudPalettes,
  cloudPartName,
  cloudPriceLong,
  cloudReachOf,
  cloudRoomLine,
  cloudSentence,
  cloudTone,
  wholeDate,
} from "./cloud-look";
import { CloudQuestions, cloudBack, Lately } from "./cloud-storage";
import { StorageHillArt } from "./computers-art";
import { useComputerDay } from "./computers-data";
import { LoadState, PageBar, PageButton, PageFooter, PageNote, PhonePage } from "./phone-page";

const home = "/settings/cloud-storage";
const leave = () => (router.canGoBack() ? router.back() : router.replace(home as Href));

/** The account a page is about, or what to show while it isn't known. */
export function useOneCloud() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const { state, session } = useAuth();
  const query = useCloudStorage();
  useCloudAlert(query);
  const account = query.data?.accounts.find((item) => item.id === id);
  const instead: ReactNode = !state.user ? null : !query.data ? (
    <PhonePage refreshScope={["settings"]}>
      <PageBar title="Cloud storage" back={cloudBack} />
      <LoadState query={query} label="Loading storage" />
    </PhonePage>
  ) : (
    <Redirect href={home as Href} />
  );
  return {
    account: state.user ? account : undefined,
    storage: query.data,
    instead,
    key: `${state.user?.id}:${session.epoch()}:${id}`,
  };
}

export function CloudAccountScreen() {
  const { account, storage, instead, key } = useOneCloud();
  return account && storage ? <Account key={key} account={account} storage={storage} /> : instead;
}

function Account({ account, storage }: { account: CloudAccount; storage: CloudStorage }) {
  const change = useCloudChange();
  const { id, label, provider, status } = account;
  const today = useComputerDay();
  const refresh = useCloudRefresh();
  const stale = status === "ready" ? cloudStaleSince(account, today) : null;
  const name = cloudName(account, storage.accounts);
  const tone = cloudTone(account, today);
  const { title: sentence, detail } = cloudSentence(account, today, name);
  const title = wholeDate(sentence);
  const [width, setWidth] = useState(0);
  // The browser draws the hill as wide as its card, so its words are never stretched.
  const size = { width: hasPictures ? 390 : width, height: hasPictures ? 208 : 260 };
  const hill =
    status === "ready" || status === "unreachable" ? cloudHill(account, today, size) : null;
  const full = `Full, ${formatStorage(account.totalBytes ?? 0)}`;
  const art = hill ? (
    <StorageHillArt hill={hill} full={full} tight={tone === "tight"} {...size} />
  ) : (
    <CloudShape account={account} today={today} x={size.width / 2} base={160} scale={2.1} />
  );
  const drawing = hill
    ? `Storage in use over the last ${hill.sinceDays} days, against ${formatStorage(account.totalBytes ?? 0)}.`
    : `${name}, ${cloudRoomLine(account)}`;
  const menu: RowAction[] = [
    {
      id: "disconnect",
      label: "Disconnect",
      icon: "trash",
      destructive: true,
      menuOnly: true,
      onPress: () =>
        confirm(
          `Disconnect ${name}?`,
          "nohmi forgets its numbers and file names. Your files stay where they are.",
          () =>
            void change
              .save((api) => api.disconnectCloud(id), `${name} is disconnected`)
              .then(({ ok }) => ok && leave()),
          true,
        ),
    },
  ];
  const signIn =
    status === "reconnect" && provider !== "icloud" ? (
      <PageButton
        primary
        label="Sign in again"
        disabled={change.pending}
        onPress={() =>
          change.signIn({
            provider,
            reach: cloudReachOf(account),
            ...(provider === "google" && label ? { address: label } : {}),
          })
        }
      />
    ) : null;
  const body = (
    <>
      <CloudQuestions
        questions={storage.questions.filter(({ accountId }) => accountId === id)}
        accounts={storage.accounts}
      />
      {status === "waiting" && provider === "icloud" && (
        <PageNote text="Apple gives other apps no way in, so a Mac you added under Devices reads the number. nohmi never asks for your Apple password." />
      )}
      {account.names === "waiting" && (
        <PageNote text="Your Mac reads the file names once it’s awake. If nothing shows up in an hour, add the Mac again under Devices, so it gets nohmi’s newest version." />
      )}
      {account.names === "blocked" && (
        <PageNote text="macOS doesn’t let nohmi see the file names. On your Mac, open System Settings, then Privacy & Security, then Files & Folders. Turn on iCloud Drive for osascript, then pull down here." />
      )}
      {stale && (
        <PageNote
          text={
            provider === "icloud"
              ? `Your Mac last read this on ${cloudDate(stale)}. It reads it again once it’s awake.`
              : `nohmi last read this on ${cloudDate(stale)}.`
          }
        />
      )}
      {status === "unreachable" && account.readAt && (
        <PageNote
          text={`${cloudProviderNames[provider]} didn’t answer lately. These are the last numbers nohmi read.`}
        />
      )}
      <Uses account={account} />
      {account.detail === "files" && <Biggest account={account} />}
      <Source account={account} />
      <Reach account={account} />
      <Lately changes={storage.changes.filter(({ accountId }) => accountId === id)} />
    </>
  );
  const palette = cloudPalettes[tone];
  if (!hasPictures)
    return (
      <PhonePage onRefresh={refresh} footer={signIn}>
        <PageBar title={name} menu={menu} back={cloudBack} />
        <View
          style={{
            borderRadius: 26,
            overflow: "hidden",
            paddingTop: 22,
            backgroundColor: palette.top,
            experimental_backgroundImage: `linear-gradient(${palette.top}, ${palette.bottom})`,
          }}
        >
          <View style={{ paddingHorizontal: 22, gap: 4 }}>
            <Text style={{ color: palette.ink, fontSize: 15, fontWeight: "600" }}>{name}</Text>
            <Text
              accessibilityRole="header"
              style={{ color: palette.ink, fontSize: 34, lineHeight: 38, fontWeight: "700" }}
            >
              {title}
            </Text>
            <Text style={{ color: palette.ink, fontSize: 16 }}>{detail}</Text>
          </View>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={drawing}
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
            style={{ height: hill ? size.height : 200 }}
          >
            {width > 0 && (
              <Svg width={width} height={hill ? size.height : 200}>
                {art}
              </Svg>
            )}
          </View>
        </View>
        {body}
      </PhonePage>
    );
  return (
    <View style={{ flex: 1 }}>
      <PageBar title={name} menu={menu} />
      <PictureScreen
        tabBar={false}
        onRefresh={refresh}
        picture={{ palette, title, detail, art, artHeight: size.height, artLabel: drawing }}
      >
        {body}
      </PictureScreen>
      {signIn && <PageFooter>{signIn}</PageFooter>}
    </View>
  );
}

const partColor = { drive: "#1a6fd6", other: "#7a45c9", trash: rowTone.gray };
/** What fills the account, each against the whole plan. */
function Uses({ account }: { account: CloudAccount }) {
  const t = useTheme();
  const { parts, provider, totalBytes, usedBytes } = account;
  const whole = totalBytes ?? usedBytes;
  const shown = parts.filter(({ bytes }) => bytes > 0);
  if (!whole || !shown.length) return null;
  return (
    <>
      <SectionTitle title="What’s using it" />
      <RowGroup>
        {shown.map((part) => {
          const name = cloudPartName(account, part, parts.length === 1);
          return (
            <View
              key={part.kind}
              accessible
              accessibilityLabel={`${name}, ${formatStorage(part.bytes)}`}
              style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: "500" }}>
                  {name}
                </Text>
                <Text style={{ color: t.secondary, fontSize: 16, ...tabular }}>
                  {formatStorage(part.bytes)}
                </Text>
              </View>
              <View
                style={{ height: 7, borderRadius: 4, overflow: "hidden", backgroundColor: t.line }}
              >
                <MeterFill
                  percent={(part.bytes / whole) * 100}
                  style={{ height: 7, borderRadius: 4, backgroundColor: partColor[part.kind] }}
                />
              </View>
            </View>
          );
        })}
      </RowGroup>
      {provider !== "dropbox" && parts.some(({ kind }) => kind === "other") && (
        <PageNote
          text={
            provider === "icloud"
              ? "Photos, backups and messages are in there. Apple only gives other apps the sum."
              : "Google only gives other apps the sum of Gmail and Photos."
          }
        />
      )}
    </>
  );
}

function Biggest({ account }: { account: CloudAccount }) {
  const { state, session } = useAuth();
  const shown = useShownInterval(namesMs);
  const { data } = useQuery({
    queryKey: ["settings", state.user?.id, session.epoch(), "cloud-files", account.id, "biggest"],
    refetchInterval: ({ state: { data } }) => !!data?.reading.length && shown,
    queryFn: () =>
      session.api().searchCloudFiles({ accountId: account.id, sort: "largest", limit: 5 }),
    staleTime: 60_000,
    meta: { scopedReadFeedback: true },
  });
  if (!data) return null;
  if (!data.files.length)
    return data.reading.length ? (
      <PageNote text="Reading file names. The biggest ones show up here." />
    ) : null;
  return (
    <>
      <SectionTitle title="Biggest files" />
      <RowGroup>
        {data.files.map((file) => (
          <CloudFileRow key={file.id} file={file} />
        ))}
        <PageRow
          title="See all files"
          onPress={() => router.push(`${home}/files?account=${account.id}&sort=largest` as Href)}
        />
      </RowGroup>
    </>
  );
}

/** Where the numbers come from, and what the plan costs. */
function Source({ account }: { account: CloudAccount }) {
  const change = useCloudChange();
  const { cost, id, label, provider, readAt, readBy, totalBytes, totalIsGuess } = account;
  const plans = icloudPlans.map((bytes) => ({ value: String(bytes), label: formatStorage(bytes) }));
  const read = readAt ? relativeTime(readAt) : null;
  return (
    <>
      <SectionTitle title="Where this comes from" />
      <RowGroup>
        {label && (
          <PageRow
            leading={<RowTile icon="profile" color={rowTone.ink} />}
            title="Account"
            detail={label}
          />
        )}
        {read && (
          <PageRow
            leading={
              <RowTile icon={provider === "icloud" ? "laptop" : "refresh"} color={rowTone.ink} />
            }
            title={provider === "icloud" ? "Read by" : "Last read"}
            {...(provider === "icloud"
              ? { detail: read, value: readBy ?? "Your Mac" }
              : { value: read })}
          />
        )}
        {provider === "icloud" && totalBytes !== null && (
          <EnumChoice
            label="Your plan"
            icon="cloud"
            value={String(totalBytes)}
            valueLabel={formatStorage(totalBytes)}
            options={plans}
            disabled={change.pending}
            onChange={(value) =>
              change.save((api) => api.updateCloudAccount(id, { totalBytes: Number(value) }))
            }
          />
        )}
        {cost && (
          <PageRow
            leading={<RowTile icon="categoryDollar" color={rowTone.ink} />}
            title="Costs"
            detail="From your transactions"
            value={cloudPriceLong(cost)}
          />
        )}
      </RowGroup>
      {provider === "icloud" && totalIsGuess && (
        <PageNote text="Apple doesn’t say which plan you have. This is the smallest one that fits, so change it if it’s wrong." />
      )}
    </>
  );
}

/** How much of it nohmi sees, and who else may use it. */
function Reach({ account }: { account: CloudAccount }) {
  const { agentAccess, detail, id, label, provider } = account;
  const query = `provider=${provider}&id=${id}${label ? `&address=${encodeURIComponent(label)}` : ""}`;
  return (
    <>
      <SectionTitle title="Access" />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="showPassword" color={rowTone.ink} />}
          title="What nohmi sees"
          value={detail === "files" ? "File names" : "How full it is"}
          action
          onPress={() => router.push(`${home}/reach?${query}` as Href)}
        />
        <PageRow
          leading={<RowTile icon="bolt" color={rowTone.ink} />}
          title="What agents can do"
          value={{ off: "Nothing", read: "Read", change: "Change" }[agentAccess]}
          action
          onPress={() => router.push(`${home}/access?id=${id}` as Href)}
        />
      </RowGroup>
    </>
  );
}
