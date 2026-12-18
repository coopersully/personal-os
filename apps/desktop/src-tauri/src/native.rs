#[cfg(not(target_os = "macos"))]
use serde_json::json;
use serde_json::Value;
#[cfg(target_os = "macos")]
use std::ffi::{c_char, CStr, CString};
use std::sync::OnceLock;
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn personal_os_native_set_callback(callback: extern "C" fn(*const c_char));
    fn personal_os_native_dispatch(request: *const c_char) -> *mut c_char;
}
#[cfg(target_os = "macos")]
extern "C" fn receive_action(data: *const c_char) {
    if data.is_null() {
        return;
    }
    let Ok(value) =
        serde_json::from_str::<Value>(&unsafe { CStr::from_ptr(data) }.to_string_lossy())
    else {
        return;
    };
    if let Some(app) = APP.get() {
        // Menu bar updates are not user intents and need no startup gate. They skip the action
        // queue; the sequence in each update keeps a late one from overwriting a newer one.
        if value["action"] == "today_menu" {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                crate::lifecycle::update_today_menu(&app, &value);
            });
            return;
        }
        crate::updates::external_intent(app, value["action"].as_str().unwrap_or(""));
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            crate::lifecycle::action(app, value).await;
        });
    }
}
pub fn initialize(app: &tauri::AppHandle) {
    let _ = APP.set(app.clone());
    #[cfg(target_os = "macos")]
    unsafe {
        personal_os_native_set_callback(receive_action);
    }
}
#[cfg(target_os = "macos")]
fn dispatch(value: Value) -> Result<Value, String> {
    let request = CString::new(value.to_string()).map_err(|e| e.to_string())?;
    let ptr = unsafe { personal_os_native_dispatch(request.as_ptr()) };
    if ptr.is_null() {
        return Err("The macOS companion did not respond.".into());
    }
    let text = unsafe { CStr::from_ptr(ptr) }
        .to_string_lossy()
        .into_owned();
    unsafe {
        libc::free(ptr.cast());
    }
    let result: Value =
        serde_json::from_str(&text).map_err(|_| "Invalid macOS companion response.")?;
    if result["ok"] == false {
        return Err(result["error"]
            .as_str()
            .unwrap_or("The macOS operation failed.")
            .into());
    }
    Ok(result)
}
#[cfg(target_os = "macos")]
pub fn launched_at_login() -> Option<bool> {
    dispatch(serde_json::json!({"op":"startup_launch_mode"}))
        .ok()?
        .get("launchedAtLogin")?
        .as_bool()
}

#[cfg(target_os = "macos")]
fn private_storage(op: &str) -> bool {
    matches!(
        op,
        "keychain_get"
            | "keychain_set"
            | "keychain_delete"
            | "ritual_bind_account"
            | "ritual_restore_account"
            | "ritual_store_read"
            | "ritual_store_write"
            | "ritual_store_delete"
    )
}

#[cfg(target_os = "macos")]
async fn storage_call(value: Value) -> Result<Value, String> {
    // Keychain may wait for a person. Keep the window responsive and keep
    // reads, writes and sign-out ordered even if a caller cancels its wait.
    static STORAGE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let guard = STORAGE.lock().await;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        dispatch(value)
    })
    .await
    .map_err(|_| "Private storage worker stopped.".to_string())?
}

pub async fn call(app: &tauri::AppHandle, value: Value) -> Result<Value, String> {
    if value["op"] == "quick_access" {
        crate::updates::external_intent(app, "capture");
        // If installation already committed, never mount a capture form that the
        // imminent restart would discard. Otherwise the authority was released.
        crate::updates::wait_for_startup(app).await;
    }
    #[cfg(target_os = "macos")]
    {
        if private_storage(value["op"].as_str().unwrap_or_default()) {
            return storage_call(value).await;
        }
        let (send, receive) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let _ = send.send(dispatch(value));
        })
        .map_err(|e| e.to_string())?;
        receive
            .await
            .map_err(|_| "macOS companion stopped.".to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        let operation = value["op"].as_str().unwrap_or("");
        if operation.starts_with("active_reminder") {
            return Err("Active reminder cards are available only on macOS.".into());
        }
        if operation.starts_with("ritual_") {
            return Err("Desktop ritual presentation is available only on macOS. Configure rituals and view account history in Settings.".into());
        }
        if operation.starts_with("keychain_") {
            let origin = value["serverUrl"].as_str().ok_or("Missing server origin")?;
            let entry = keyring::Entry::new("app.personal-os.desktop.session", origin)
                .map_err(|e| e.to_string())?;
            match operation {
                "keychain_get" => {
                    return match entry.get_password() {
                        Ok(secret) => Ok(json!({"ok":true,"value":secret})),
                        Err(keyring::Error::NoEntry) => Ok(json!({"ok":true,"value":null})),
                        Err(e) => Err(e.to_string()),
                    }
                }
                "keychain_set" => entry
                    .set_password(value["value"].as_str().ok_or("Missing credential")?)
                    .map_err(|e| e.to_string())?,
                "keychain_delete" => match entry.delete_credential() {
                    Ok(()) | Err(keyring::Error::NoEntry) => {}
                    Err(e) => return Err(e.to_string()),
                },
                _ => return Err("Invalid credential operation".into()),
            }
        }
        Ok(
            json!({"ok":true,"notificationPermission":"unavailable","launchAtLogin":false,"widgetsAvailable":false,"value":null}),
        )
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn storage_worker_accepts_only_storage_and_validates_before_access() {
        // The malformed requests exercise the linked Swift dispatcher without
        // reading, writing or prompting for any credential or encrypted file.
        for (op, missing) in [
            ("keychain_get", "serverUrl"),
            ("keychain_set", "serverUrl"),
            ("keychain_delete", "serverUrl"),
            ("ritual_bind_account", "serverUrl"),
            ("ritual_restore_account", "serverUrl"),
            ("ritual_store_read", "identity"),
            ("ritual_store_write", "ritual storage"),
            ("ritual_store_delete", "identity"),
        ] {
            assert!(private_storage(op));
            let error = storage_call(serde_json::json!({"op":op}))
                .await
                .unwrap_err();
            assert_eq!(error, format!("Missing {missing}"));
        }
        for op in [
            "clear",
            "startup_launch_mode",
            "ritual_backdrop",
            "keychain_unknown",
        ] {
            assert!(!private_storage(op));
            let error = storage_call(serde_json::json!({"op":op}))
                .await
                .unwrap_err();
            assert_eq!(error, "Not a private storage operation");
        }
    }
}
