import { WebView } from "react-native-webview";
import { type ExampleMessage, readExampleMessage } from "./example";

/** Runs an example in a web view that shares nothing with the app and can't leave its page. */
export function Runner({
  html,
  height,
  onMessage,
}: {
  html: string;
  height: number;
  onMessage: (message: ExampleMessage) => void;
}) {
  return (
    <WebView
      accessibilityLabel="Result"
      source={{ html, baseUrl: "about:blank" }}
      // An address left off this list would be opened in Safari. All of them are refused below.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={({ url }) => url === "about:blank" || url === "about:srcdoc"}
      incognito
      sharedCookiesEnabled={false}
      allowsLinkPreview={false}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      allowsInlineMediaPlayback
      nestedScrollEnabled
      onMessage={({ nativeEvent }) => {
        const message = readExampleMessage(nativeEvent.data);
        if (message) onMessage(message);
      }}
      style={{ height, backgroundColor: "#ffffff" }}
    />
  );
}
