import {
  FinanceWorkspaceAccess,
  RendererLink,
  useRendererLocation,
} from "@personal-os/web/expo-host";
import { Navigator, Slot } from "expo-router";
import { useContext } from "react";
import { View } from "react-native";
import { WebWorkspaceActive } from "../../../navigation/web-workspace-slot";
import { useTheme } from "../../../theme";

export default function FinanceLayout() {
  const active = useContext(WebWorkspaceActive);
  return <Navigator>{active ? <FinanceContent /> : null}</Navigator>;
}

function FinanceContent() {
  const location = useRendererLocation();
  const theme = useTheme();
  // The expanded desktop views retain bulk tools and detailed layout preferences.
  const detailed = [
    "/finances",
    "/finances/accounts",
    "/finances/spending",
    "/finances/plan",
    // A linked transaction opens the full ledger at that transaction.
    "/finances/transactions",
  ].includes(location.pathname);
  const params = new URLSearchParams(location.search);
  params.set("layout", "expanded");
  return (
    <FinanceWorkspaceAccess>
      <View style={{ flex: 1, minHeight: 0 }}>
        {detailed && (
          <RendererLink
            to={location.pathname + "?" + params}
            style={{
              alignSelf: "flex-end",
              minHeight: 44,
              display: "flex",
              alignItems: "center",
              paddingInline: 12,
              color: theme.secondary,
            }}
          >
            Detailed view
          </RendererLink>
        )}
        <Slot />
      </View>
    </FinanceWorkspaceAccess>
  );
}
