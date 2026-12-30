import { useEffect, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeaderCircle, headerTone } from "../../components/header-circle";
import { spacing, touchTarget, useTheme } from "../../theme";
import { SignIn } from "./sign-in";
import { noteSignIn } from "./tour-memory";
import { Welcome } from "./welcome";

/** Welcome, then sign-in. The tour follows, once permissions and first setup are done. */
export default function SignInEntry() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [signingIn, setSigningIn] = useState(false);
  useEffect(noteSignIn, []);
  if (!signingIn) return <Welcome onSignIn={() => setSigningIn(true)} />;
  return (
    <View style={{ flex: 1 }}>
      {/* The keyboard pushes the form up, and it must stop below the way back. */}
      <SignIn top={insets.top + 6 + touchTarget + spacing.sm} />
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
