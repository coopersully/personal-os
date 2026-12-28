import { expect, it } from "vitest";
import { currentWebLink, originStorageScope } from "./origin";

it("keeps the production app's stored names from before the move to nohmi.xyz", () => {
  expect(originStorageScope("https://api.nohmi.xyz")).toBe(
    "https_3A_2F_2Fnohmi-api.coopersully.me",
  );
  expect(originStorageScope("http://127.0.0.1:8787")).toBe("http_3A_2F_2F127.0.0.1_3A8787");
});

it("reads links to the app's earlier addresses as links to the current one", () => {
  for (const link of [
    "https://nohmi.coopersully.me/mail?thread=a",
    "https://nohmi.xyz/mail?thread=a",
  ])
    expect(currentWebLink(link)).toBe("https://app.nohmi.xyz/mail?thread=a");
  for (const link of [
    "https://nohmi.coopersully.me.evil.test/mail?thread=a",
    "https://nohmi.xyz.evil.test/mail?thread=a",
    "https://app.nohmi.xyz/mail?thread=a",
    "personal-os://mail?thread=a",
  ])
    expect(currentWebLink(link)).toBe(link);
});
