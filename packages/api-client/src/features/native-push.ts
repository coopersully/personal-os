import type {
  AllWorkspaceAlerts,
  AppBadge,
  AppBadgeInput,
  NativePushDeviceInput,
  NativePushDeviceRegistration,
  NativePushEventDestination,
  NativePushPhone,
  NativePushPhoneInput,
  WorkspaceAlerts,
  WorkspaceAlertsUpdate,
  WorkspaceAppId,
} from "@personal-os/domain";
import type { FinanceRequest } from "./finances.js";

export function createNativePushApi(request: FinanceRequest) {
  return {
    registerNativePushDevice(input: NativePushDeviceInput): Promise<NativePushDeviceRegistration> {
      return request(`/v1/native-push/devices/${encodeURIComponent(input.installationId)}`, {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    disableNativePushDevice(installationId: string): Promise<{ disabled: true }> {
      return request(`/v1/native-push/devices/${encodeURIComponent(installationId)}`, {
        method: "DELETE",
      });
    },
    /** Says which workspace apps are on this iPhone and learns which of them show their own alerts. */
    updateNativePushPhone(phoneId: string, input: NativePushPhoneInput): Promise<NativePushPhone> {
      return request(`/v1/native-push/phones/${encodeURIComponent(phoneId)}`, {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    getWorkspaceAlerts(): Promise<AllWorkspaceAlerts> {
      return request("/v1/native-push/alerts");
    },
    updateWorkspaceAlerts(
      workspace: WorkspaceAppId,
      input: WorkspaceAlertsUpdate,
    ): Promise<{ alerts: WorkspaceAlerts }> {
      return request(`/v1/native-push/alerts/${encodeURIComponent(workspace)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    /** Counts what waits now, for the icon of the app that asks. */
    refreshAppBadge(input: AppBadgeInput): Promise<AppBadge> {
      return request("/v1/native-push/badge", { method: "POST", body: JSON.stringify(input) });
    },
    getNativePushEvent(
      eventId: string,
      installationId: string,
    ): Promise<NativePushEventDestination> {
      return request(
        `/v1/native-push/events/${encodeURIComponent(eventId)}?installationId=${encodeURIComponent(installationId)}`,
      );
    },
  };
}
