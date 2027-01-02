import type { FinanceRequest } from "./finances.js";
import { createNativePushApi } from "./native-push.js";

it("uses human device endpoints and supplies installation identity for event resolution", async () => {
  const request = vi.fn(async () => ({ audience: "opaque" })) as unknown as FinanceRequest;
  const api = createNativePushApi(request);
  const input = {
    installationId: "device",
    token: "ab".repeat(32),
    environment: "production" as const,
    financeEnabled: true,
  };
  await api.registerNativePushDevice(input);
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/devices/device", {
    method: "PUT",
    body: JSON.stringify(input),
  });
  await api.disableNativePushDevice("device");
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/devices/device", { method: "DELETE" });
  await api.getNativePushEvent("event", "device");
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/events/event?installationId=device");
  await api.updateNativePushPhone("phone", { installed: ["mail"] });
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/phones/phone", {
    method: "PUT",
    body: JSON.stringify({ installed: ["mail"] }),
  });
  await api.getWorkspaceAlerts();
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/alerts");
  await api.updateWorkspaceAlerts("mail", { decisions: "soon" });
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/alerts/mail", {
    method: "PATCH",
    body: JSON.stringify({ decisions: "soon" }),
  });
  await api.refreshAppBadge({ installationId: "device", app: "mail" });
  expect(request).toHaveBeenLastCalledWith("/v1/native-push/badge", {
    method: "POST",
    body: JSON.stringify({ installationId: "device", app: "mail" }),
  });
});
