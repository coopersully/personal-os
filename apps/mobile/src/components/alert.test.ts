import { afterEach, expect, it, vi } from "vitest";
import { Alert } from "./alert";

const h = vi.hoisted(() => ({ alert: vi.fn(), platform: { OS: "web" } }));
vi.mock("react-native", () => ({ Alert: { alert: h.alert }, Platform: h.platform }));

afterEach(() => {
  vi.unstubAllGlobals();
  h.alert.mockClear();
  h.platform.OS = "web";
});

it("asks through the browser and answers with the matching button", () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  const keep = vi.fn();
  const remove = vi.fn();
  const ask = () =>
    Alert.alert("Remove this?", "It cannot be undone.", [
      { text: "Keep", style: "cancel", onPress: keep },
      { text: "Remove", style: "destructive", onPress: remove },
    ]);
  ask();
  expect(keep).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
  ask();
  expect(remove).toHaveBeenCalledOnce();
  expect(confirm).toHaveBeenCalledWith("Remove this?\n\nIt cannot be undone.");
  expect(h.alert).not.toHaveBeenCalled();
});

it("uses the system alert on iPhone", () => {
  h.platform.OS = "ios";
  const buttons = [{ text: "Cancel", style: "cancel" as const }];
  Alert.alert("Title", "Message", buttons);
  expect(h.alert).toHaveBeenCalledWith("Title", "Message", buttons);
});
