import { Redirect } from "expo-router";

/** The browser sets an account up at `/setup`, so this address opens Today. */
export default function BrowserAddress() {
  return <Redirect href="/" />;
}
