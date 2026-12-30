import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeaderCircle, headerTone } from "../../components/header-circle";
import { useTheme } from "../../theme";
import { SignUp } from "../onboarding/sign-up";
import { useAuth } from "./context";
import { SignIn } from "./sign-in";

/** Making an account starts here, and people who have one go on to sign-in. */
export default function SignInEntry() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  if (!signingIn) return <SignUp welcome session={session} onSignIn={() => setSigningIn(true)} />;
  return (
    <View style={{ flex: 1 }}>
      <SignIn />
      <View style={{ position: "absolute", left: 18, top: insets.top + 6 }}>
        <HeaderCircle
          icon="chevron"
          label="Back"
          back
          tone={headerTone(t, null)}
          onPress={() => setSigningIn(false)}
        />
      </View>
    </View>
  );
}
