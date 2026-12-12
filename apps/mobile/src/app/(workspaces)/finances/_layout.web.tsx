import {
  FinanceWorkspaceAccess,
  RendererHeaderControls,
  RendererLink,
  useRendererLocation,
  useRendererPageHeader,
} from "@personal-os/web/renderer";
import { Navigator, Slot } from "expo-router";
import { useContext } from "react";
import { View } from "react-native";
import { FinanceBrowserFrame } from "../../../features/finances/browser-frame";
import { WebWorkspaceActive } from "../../../navigation/web-workspace-slot";
import { useTheme } from "../../../theme";

export default function FinanceLayout() {
  const active = useContext(WebWorkspaceActive);
  return <Navigator>{active ? <FinanceContent /> : null}</Navigator>;
}

function FinanceContent() {
  const location = useRendererLocation();
  const theme = useTheme();
  const shellTitle = useRendererPageHeader();
  // The expanded desktop views retain bulk tools and detailed layout preferences.
  const detailed = [
    "/finances",
    "/finances/accounts",
    "/finances/spending",
    "/finances/plan",
    // A linked transaction opens the full ledger at that transaction.
    "/finances/transactions",
  ].includes(location.pathname.replace(/\/+$/, ""));
  const params = new URLSearchParams(location.search);
  params.set("layout", "expanded");
  const action = detailed ? (
    <RendererLink
      to={`${location.pathname}?${params}`}
      style={{
        minHeight: 44,
        display: "flex",
        alignItems: "center",
        paddingInline: 4,
        fontSize: 14,
        fontWeight: 500,
        whiteSpace: "nowrap",
        color: theme.secondary,
      }}
    >
      Detailed view
    </RendererLink>
  ) : null;
  return (
    <FinanceWorkspaceAccess>
      {shellTitle && action && (
        <RendererHeaderControls label="Finance view">{action}</RendererHeaderControls>
      )}
      <FinanceBrowserFrame.Provider
        value={{ shellTitle, inlineAction: shellTitle ? null : action }}
      >
        <View style={{ flex: 1, minHeight: 0 }}>
          <Slot />
        </View>
      </FinanceBrowserFrame.Provider>
    </FinanceWorkspaceAccess>
  );
}
