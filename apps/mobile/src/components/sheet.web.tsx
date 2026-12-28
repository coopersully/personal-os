import { type ModalProps, Modal as NativeModal, useWindowDimensions, View } from "react-native";
import { radius, useTheme } from "../theme";

/** From this width a browser shows the sidebar layout, and a sheet no longer fills the window. */
const wideWidth = 768;
const sheetSize = { width: 640, height: 760 };

/**
 * A browser gives every modal the whole window. In a wide one, a sheet is a panel in the middle
 * with the page still around it, as on the iPad.
 */
export function Sheet(props: ModalProps) {
  const { width, height } = useWindowDimensions();
  const t = useTheme();
  const sheet = props.presentationStyle === "pageSheet" || props.presentationStyle === "formSheet";
  if (!sheet || width < wideWidth) return <NativeModal {...props} />;
  return (
    <NativeModal {...props} transparent animationType="fade">
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "rgba(0,0,0,0.32)",
        }}
      >
        <View
          style={{
            width: sheetSize.width,
            height: Math.min(sheetSize.height, height - 64),
            overflow: "hidden",
            borderRadius: radius.panel,
            backgroundColor: t.canvas,
          }}
        >
          {props.children}
        </View>
      </View>
    </NativeModal>
  );
}
