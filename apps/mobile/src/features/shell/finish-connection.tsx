import { ApiClientError } from "@personal-os/api-client";
import { signInHref } from "@personal-os/client-features/navigation";
import { type FinishConnectionInput, finishConnectionPath } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FootButton } from "../../components/forms/foot-buttons";
import { Placeholder } from "../../components/placeholder";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { SetupPage } from "../auth/setup-page";
import { connectionAnswer, connectionAppLink } from "../settings/finish-connection";
import { errorMessage } from "../tasks/data";
import { isDesktopHost } from "./desktop-host";
import { fillWindow } from "./fill-window";
import { shellNavigate } from "./navigate";

const names: Record<FinishConnectionInput["provider"], string> = {
  google: "Google",
  dropbox: "Dropbox",
  x: "X",
};
const restartHref = "/settings?section=connections&connection_result=restart_required";
const appLink = (search: string) => (isDesktopHost() ? null : connectionAppLink(search));

function Page({
  title,
  detail,
  foot,
  children,
}: {
  title: string;
  detail?: string;
  foot: ReactNode;
  children?: ReactNode;
}) {
  return (
    <View style={styles.page}>
      <SetupPage title={title} {...(detail ? { detail } : {})} foot={foot}>
        {children}
      </SetupPage>
    </View>
  );
}

function OpenAppButton({ link }: { link: string }) {
  const t = useTheme();
  return (
    <FootButton
      label="Open nohmi"
      color={t.primary}
      ink={t.onPrimary}
      onPress={() => window.location.assign(link)}
    />
  );
}

/** A provider sent someone back to a browser that is not signed in, as after starting in an app. */
export function ConnectionSignedOutScreen({ search }: { search: string }) {
  const t = useTheme();
  const answer = connectionAnswer(search);
  const link = answer && appLink(search);
  const signIn = () => router.push(signInHref(`${finishConnectionPath}${search}`) as Href);
  return (
    <Page
      title={answer ? `Finish connecting ${names[answer.provider]}` : "Start the connection again"}
      detail={
        !answer
          ? "Part of the link is missing. Sign in and connect the account again."
          : link
            ? "Go back to the nohmi app to finish. Nothing is connected until you do."
            : "Sign in to the account you started from. Nothing is connected until you do."
      }
      foot={
        link ? (
          <>
            <FootButton label="Sign in here" onPress={signIn} />
            <OpenAppButton link={link} />
          </>
        ) : (
          <FootButton label="Sign in" color={t.primary} ink={t.onPrimary} onPress={signIn} />
        )
      }
    />
  );
}

/** Finishes a sign-in this person started at a provider, then shows how it went on its own page. */
export function FinishConnectionScreen({ search }: { search: string }) {
  const t = useTheme();
  const { session } = useAuth();
  const [failure, setFailure] = useState<unknown>();
  // Someone who went elsewhere while this was finishing stays where they went.
  const shown = useRef(true);
  const finish = useCallback(async () => {
    setFailure(undefined);
    const answer = connectionAnswer(search);
    if (!answer) return shellNavigate(restartHref, { replace: true });
    try {
      const next = await session.api().finishConnection(answer);
      if (shown.current) shellNavigate(next, { replace: true });
    } catch (error) {
      setFailure(error);
    }
  }, [search, session]);
  useEffect(() => {
    shown.current = true;
    void finish();
    return () => {
      shown.current = false;
    };
  }, [finish]);
  if (!failure)
    return (
      <Page title="Finishing your connection" foot={null}>
        <Placeholder label="Finishing your connection" />
      </Page>
    );
  const notTheirs = failure instanceof ApiClientError && failure.status === 404;
  const link = notTheirs ? appLink(search) : null;
  return (
    <Page
      title={notTheirs ? "This isn’t your connection" : "Couldn’t finish the connection"}
      detail={
        notTheirs
          ? "It was started from another nohmi account, or it has ended. Nothing was connected."
          : errorMessage(failure)
      }
      foot={
        <>
          <FootButton
            label={link ? "Stay here" : "Close"}
            onPress={() => shellNavigate("/", { replace: true })}
          />
          {link ? (
            <OpenAppButton link={link} />
          ) : notTheirs ? null : (
            <FootButton
              label="Try again"
              color={t.primary}
              ink={t.onPrimary}
              onPress={() => void finish()}
            />
          )}
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  // The document itself does not scroll, so the page fills the window and scrolls inside it.
  page: { ...fillWindow, maxWidth: 520, maxHeight: 820, margin: "auto" },
});
