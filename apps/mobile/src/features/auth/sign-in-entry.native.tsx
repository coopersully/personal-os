import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { SignIn } from "./sign-in";
import { WorkspaceTourScreen } from "./workspace-tour-screen";

const seenKey = "personal-os.mobile.workspace-tour.v1";
export default function SignInEntry() {
  const [show, setShow] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    SecureStore.getItemAsync(seenKey).then(
      (value) => {
        if (current) setShow(value !== "seen");
      },
      () => {
        if (current) setShow(false);
      },
    );
    return () => {
      current = false;
    };
  }, []);
  if (show === null) return null;
  if (!show) return <SignIn />;
  return (
    <WorkspaceTourScreen
      finishLabel="Sign in"
      onFinish={() => {
        setShow(false);
        // Access to sign-in does not depend on remembering the introduction.
        void SecureStore.setItemAsync(seenKey, "seen").catch(() =>
          actionToast("Save tour").error(
            "The introduction may appear again the next time you open nohmi.",
          ),
        );
      }}
    />
  );
}
