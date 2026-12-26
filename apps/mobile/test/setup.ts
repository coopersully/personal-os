import { expect, vi } from "vitest";

// The iPhone app's engine, Hermes, has only these parts of `Intl`. Node has all of it, so without
// this a page that closes the app on a phone passes its tests. Browser-only pages keep the rest.
const file = expect.getState().testPath ?? "";
if (/[\\/]apps[\\/]mobile[\\/]/.test(file) && !file.includes(".web.")) {
  const onPhone = ["Collator", "DateTimeFormat", "NumberFormat", "getCanonicalLocales"];
  for (const name of Object.getOwnPropertyNames(Intl))
    if (!onPhone.includes(name)) Reflect.deleteProperty(Intl, name);
}

// Expo screens report through `actionToast`, which decides whether a toast, the button, the form or
// the page shows it. A feature's tests check what it reports, so a file that mocks `sonner-native`
// hears every report on that mock under its method's name: `loading`, `success` or `error`. Where
// each one shows is tested in components/action-toast.test.ts and feedback-places.test.tsx, which
// unmock both modules. A test of a feature can still assert the message on screen.
vi.mock("../src/components/action-toast", async (importOriginal) => {
  const { hearFeedback } = await import("./feedback");
  return hearFeedback(await importOriginal());
});
vi.mock("../src/components/page-focus", () => ({ usePageFocused: () => true }));
// The library loads React Native itself, which Node can't. A file that asserts toasts mocks its own.
vi.mock("sonner-native", () => ({
  toast: Object.assign(() => {}, {
    dismiss: () => {},
    error: () => {},
    info: () => {},
    loading: () => {},
    success: () => {},
  }),
}));
// So does the clipboard. A file that asserts what was copied mocks its own.
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
// And the Keychain. A file that asserts what is remembered mocks its own.
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
// And the maker of new ids. A file that asserts an id mocks its own.
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
// And the parts of the header's blur. A file that asserts how it is drawn mocks its own.
vi.mock("@react-native-masked-view/masked-view", () => ({ default: () => null }));
vi.mock("expo-blur", () => ({ BlurView: () => null }));
vi.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
