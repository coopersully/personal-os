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
import { expandedFinanceRoute } from "../../../features/finances/web-route";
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
