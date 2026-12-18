/**
 * The browser's ritual device id. The browser has no secure store, so it shares the web host's
 * `localStorage` key: Expo and web ritual screens in one browser report the same device.
 */
export function ritualDeviceId(): Promise<string> {
  try {
    let id = localStorage.getItem("nohmi.ritual-device");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("nohmi.ritual-device", id);
    }
    return Promise.resolve(id);
  } catch (error) {
    return Promise.reject(error);
  }
}
