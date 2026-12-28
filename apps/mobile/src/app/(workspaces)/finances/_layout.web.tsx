import {
  FinanceWorkspaceAccess,
  RendererLink,
  useRendererLocation,
} from "@personal-os/web/renderer";
import { Navigator } from "expo-router";
import { useContext } from "react";
import { View } from "react-native";
import { FinanceBrowserAction } from "../../../features/finances/browser-action";
import { expandedFinanceRoute } from "../../../features/finances/web-route";
import { WebWorkspaceActive, WebWorkspaceSlot } from "../../../navigation/web-workspace-slot";
import { useTheme } from "../../../theme";

export default function FinanceLayout() {
  const active = useContext(WebWorkspaceActive);
  return <Navigator>{active ? <FinanceContent /> : null}</Navigator>;
}

function FinanceContent() {
  const location = useRendererLocation();
  const theme = useTheme();
  const detailed = expandedFinanceRoute(location.pathname, location.search);
  const action = detailed ? (
    <RendererLink
      to={detailed}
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
      <FinanceBrowserAction.Provider value={action}>
        <View style={{ flex: 1, minHeight: 0 }}>
          <WebWorkspaceSlot />
        </View>
      </FinanceBrowserAction.Provider>
    </FinanceWorkspaceAccess>
  );
}
