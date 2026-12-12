use crate::{
    desktop::DesktopState,
    transport::{send, ApiRequest},
};
use serde_json::{json, Value};
#[cfg(target_os = "macos")]
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
#[cfg(target_os = "macos")]
#[derive(Default)]
struct StartupVisibility {
    hidden_by_user: AtomicBool,
}

#[cfg(any(target_os = "macos", test))]
fn should_restore_startup_window(launched_at_login: Option<bool>, hidden_by_user: bool) -> bool {
    launched_at_login == Some(false) && !hidden_by_user
}

pub fn show(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    {
        if let Some(visibility) = app.try_state::<StartupVisibility>() {
            visibility.hidden_by_user.store(false, Ordering::Relaxed);
        }
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
        let _ = app.set_dock_visibility(true);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
pub fn hide(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(visibility) = app.try_state::<StartupVisibility>() {
            visibility.hidden_by_user.store(true, Ordering::Relaxed);
        }
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
        let _ = app.set_dock_visibility(false);
    }
}
/// Canonical Settings pages the tray menu opens (`/settings?page=…`, NOH-158).
pub const DESKTOP_SETTINGS_ROUTE: &str = "/settings?page=desktop";
pub const RITUAL_SETTINGS_ROUTE: &str = "/settings?page=rituals";
pub fn safe_route(path: &str) -> bool {
    if path.contains(['\\', '#', '\r', '\n']) || path.contains("..") {
        return false;
    }
    let route = path.split('?').next().unwrap_or("");
    [
        "/today",
        "/tasks",
        "/reminders",
        "/calendar",
        "/settings",
        "/finances",
        "/mail",
        "/goals",
        "/motives",
    ]
    .iter()
    .any(|root| route == *root || route.starts_with(&format!("{root}/")))
}
pub async fn forward(app: &tauri::AppHandle, value: Value) {
    *app.state::<DesktopState>().pending_action.lock().await = Some(value);
    let _ = app.emit("desktop-action", ());
}
pub fn deep_link(app: &tauri::AppHandle, url: url::Url) {
    if url.scheme() != "nohmi" || !url.username().is_empty() || url.password().is_some() {
        return;
    }
    let params: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
    let value = match url.host_str() {
        Some("open") => {
            json!({"action":"open","path":params.get("path").map(String::as_str).unwrap_or("/today")})
        }
        Some("join") => {
            json!({"action":"join","url":params.get("url"),"serverUrl":params.get("serverUrl"),"accountId":params.get("accountId")})
        }
        _ => return,
    };
    crate::updates::external_intent(app, value["action"].as_str().unwrap_or(""));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        action(app, value).await;
    });
}
pub async fn action(app: tauri::AppHandle, value: Value) {
    let action = value["action"].as_str().unwrap_or("");
    crate::updates::external_intent(&app, action);
    crate::updates::wait_for_startup(&app).await;
    if matches!(action, "complete" | "join") {
        let state = app.state::<DesktopState>();
        let settings = state.settings.lock().await;
        if value["serverUrl"].as_str() != Some(settings.server_url.as_str()) {
            return;
        }
        let account = state.account_id.lock().await;
        if action == "join" && account.is_none() {
            *state.deferred_action.lock().await = Some((std::time::Instant::now(), value.clone()));
            state.refresh.notify_one();
            show(&app);
            return;
        }
        if value["accountId"].as_str() != account.as_deref() {
            return;
        }
    }
    match action {
        "pet_toggle" => {
            if crate::pet::toggle(&app).await.is_err() {
                show(&app);
                forward(&app, json!({"action":"error","message":"Could not open pet quick access. Try again."})).await;
            }
        }
        "pet_disable" => {
            if crate::desktop::disable_pet(app.clone()).await.is_err() {
                show(&app);
                forward(&app, json!({"action":"error","message":"Could not disable the pet. Try again in Desktop pet settings."})).await;
            }
        }
        "pet_hide" => crate::pet::hide(&app),
        "pet_presentation" => {
            if let Some(window) = app.get_webview_window("pet") {
                let _ = window.emit("pet-presentation", &value);
            }
        }
        "pet_snapshot_changed" => {
            if let Some(window) = app.get_webview_window("pet") {
                let _ = window.emit("pet-snapshot-changed", ());
            }
        }
        "pet_clear" => {
            if let Some(window) = app.get_webview_window("pet") {
                let _ = window.destroy();
            }
        }
        "open" => {
            if let Some(path) = value["path"].as_str().filter(|p| safe_route(p)) {
                show(&app);
                forward(&app, json!({"action":"open","path":path})).await;
            }
        }
        "capture" => {
            if ["task", "reminder", "event"].contains(&value["kind"].as_str().unwrap_or("")) {
                show(&app);
                forward(&app, value).await;
            }
        }
        "join" => {
            if let Some(raw) = value["url"].as_str() {
                if let Ok(url) = url::Url::parse(raw) {
                    if url.scheme() == "https"
                        && url.host_str().is_some()
                        && url.username().is_empty()
                        && url.password().is_none()
                    {
                        let _ = app.opener().open_url(raw, None::<&str>);
                    }
                }
            }
        }
        "complete" => {
            let kind = value["kind"].as_str().unwrap_or("");
            let id = value["id"].as_str().unwrap_or("");
            if !["task", "reminder"].contains(&kind)
                || id.is_empty()
                || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            {
                return;
            }
            let server_url = value["serverUrl"].as_str().unwrap_or("").to_string();
            let result = send(
                &app,
                ApiRequest {
                    server_url,
                    path: format!("/v1/{kind}s/{id}/complete"),
                    method: "POST".into(),
                    body: Some("{\"completed\":true}".into()),
                    expected_account_id: value["accountId"].as_str().map(str::to_owned),
                },
            )
            .await;
            match result {
                Ok(r) if (200..300).contains(&r.status) => {
                    let _ = app.emit("desktop-material-changed", ());
                }
                _ => {
                    show(&app);
                    forward(&app,json!({"action":"error","message":"Could not complete this item. Open it to retry or sign in again."})).await;
                }
            }
        }
        "active_reminder_complete" => {
            crate::active_reminders::complete(app.clone(), value).await;
        }
        "active_reminders_refresh" => {
            app.state::<crate::active_reminders::ActiveReminderRuntime>()
                .refresh
                .notify_one();
        }
        "hide" => hide(&app),
        "ritual_refresh" => {
            app.state::<crate::ritual::RitualRuntime>()
                .refresh
                .notify_one();
        }
        "refresh" => {
            app.state::<crate::active_reminders::ActiveReminderRuntime>()
                .refresh
                .notify_one();
            app.state::<DesktopState>().refresh.notify_one();
            app.state::<crate::ritual::RitualRuntime>()
                .refresh
                .notify_one();
        }
        _ => {}
    }
}
pub async fn resume_deferred(app: &tauri::AppHandle) {
    let deferred = app
        .state::<DesktopState>()
        .deferred_action
        .lock()
        .await
        .take();
    if let Some((created, value)) = deferred {
        if created.elapsed() < std::time::Duration::from_secs(600) {
            action(app.clone(), value).await;
        }
    }
}
fn menu_starts_interaction(id: &str) -> bool {
    matches!(id, "open" | "settings" | "ritual" | "quick")
        || crate::menu_bar::menu_id_is_calendar(id)
        || crate::menu_bar::menu_id_is_ritual(id)
}
/// The tray menu: today's next events first (NOH-187), then the app's own items.
pub fn tray_menu(
    app: &tauri::AppHandle,
    rows: &[crate::menu_bar::Row],
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use crate::menu_bar::{label, Row};
    use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
    let mut items: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        let (id, enabled) = match row {
            Row::Ritual(_) => ("ritual-due".to_string(), true),
            Row::Join(_) => ("calendar-join".to_string(), true),
            Row::Outdated => (format!("calendar-outdated-{index}"), false),
            _ => (format!("calendar-event-{index}"), true),
        };
        items.push(Box::new(MenuItem::with_id(
            app,
            id,
            label(row, &chrono::Local),
            enabled,
            None::<&str>,
        )?));
    }
    if !items.is_empty() {
        items.push(Box::new(PredefinedMenuItem::separator(app)?));
    }
    items.push(Box::new(MenuItem::with_id(
        app,
        "open",
        "Open nohmi",
        true,
        None::<&str>,
    )?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "ritual",
        "Open current ritual",
        true,
        None::<&str>,
    )?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "quick",
        "Quick access",
        true,
        None::<&str>,
    )?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "settings",
        "Settings…",
        true,
        None::<&str>,
    )?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "quit",
        "Quit nohmi",
        true,
        None::<&str>,
    )?));
    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = items.iter().map(|item| item.as_ref()).collect();
    Menu::with_items(app, &refs)
}
pub fn setup(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    app.manage(StartupVisibility::default());

    use tauri::{
        menu::{Menu, MenuItem},
        tray::TrayIconBuilder,
    };
    let menu = tray_menu(app, &[])?;
    let mut tray = TrayIconBuilder::with_id(crate::menu_bar::TRAY_ID)
        .menu(&menu)
        .tooltip("nohmi")
        .on_menu_event(|app, event| {
            if menu_starts_interaction(event.id.as_ref()) {
                crate::updates::external_intent(app, "open");
            }
            let app = app.clone();
            match event.id.as_ref() {
                "open" => {
                    crate::updates::schedule(&app);
                    show(&app);
                }
                "quit" => app.exit(0),
                "settings" => {
                    show(&app);
                    tauri::async_runtime::spawn(async move {
                        forward(&app, json!({"action":"open","path":DESKTOP_SETTINGS_ROUTE})).await;
                    });
                }
                "ritual" | "ritual-due" => {
                    tauri::async_runtime::spawn(async move {
                        if crate::ritual::ritual_open(app.clone()).await.is_err() {
                            show(&app);
                            forward(&app, json!({"action":"open","path":RITUAL_SETTINGS_ROUTE}))
                                .await;
                        }
                    });
                }
                "quick" => {
                    tauri::async_runtime::spawn(async move {
                        let _ = crate::native::call(&app, json!({"op":"quick_access"})).await;
                    });
                }
                "calendar-join" => {
                    // The link belongs to the account its menu was built for; `action` refuses it
                    // when another account is signed in now.
                    if let Some((url, server, account)) = crate::menu_bar::join_target() {
                        tauri::async_runtime::spawn(async move {
                            let value = crate::menu_bar::join_action(&url, &server, Some(&account));
                            action(app, value).await;
                        });
                    }
                }
                id if crate::menu_bar::menu_id_is_calendar(id) => {
                    show(&app);
                    tauri::async_runtime::spawn(async move {
                        forward(&app, json!({"action":"open","path":"/calendar"})).await;
                    });
                }
                _ => {}
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    #[cfg(target_os = "macos")]
    {
        let application_menu = Menu::default(app)?;
        if let Some(submenu) = application_menu
            .items()?
            .first()
            .and_then(|item| item.as_submenu())
        {
            submenu.insert(
                &MenuItem::with_id(app, "settings", "Settings…", true, Some("CmdOrCtrl+,"))?,
                1,
            )?;
        }
        app.set_menu(application_menu)?;
    }
    crate::native::initialize(app);
    #[cfg(target_os = "macos")]
    let launched_at_login = crate::native::launched_at_login();
    #[cfg(not(target_os = "macos"))]
    let launched_at_login = Some(false);
    if launched_at_login == Some(true) {
        hide(app);
    } else {
        show(app);
    }
    let deep_app = app.clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            deep_link(&deep_app, url);
        }
    });
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        for url in urls {
            deep_link(app, url);
        }
    }

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        crate::updates::wait_for_startup(&app).await;
        let settings = app.state::<DesktopState>().settings.lock().await.clone();
        match crate::native::call(&app, json!({"op":"configure","settings":settings})).await {
            Ok(_) => {
                #[cfg(target_os = "macos")]
                {
                    let foreground_app = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        let visibility = foreground_app.state::<StartupVisibility>();
                        if should_restore_startup_window(
                            launched_at_login,
                            visibility.hidden_by_user.load(Ordering::Relaxed),
                        ) {
                            show(&foreground_app);
                        }
                    });
                }
            }
            Err(error) => {
                let _ = app.emit("desktop-native-error", error);
            }
        }
        if cfg!(target_os = "macos") {
            tokio::join!(
                crate::coordinator::run(app.clone()),
                crate::active_reminders::run(app)
            );
        } else {
            crate::coordinator::run(app).await;
        }
    });
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn main_starts_hidden_until_the_launch_mode_is_resolved() {
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("valid desktop configuration");
        let windows = config["app"]["windows"]
            .as_array()
            .expect("configured windows");
        let main = windows
            .iter()
            .find(|window| window["label"] == "main")
            .expect("main window");
        assert_eq!(main["visible"], false);
    }

    #[test]
    fn interactive_startup_raises_window_without_overriding_login_or_user_hide() {
        assert!(should_restore_startup_window(Some(false), false));
        assert!(!should_restore_startup_window(Some(true), false));
        assert!(!should_restore_startup_window(Some(false), true));
        assert!(!should_restore_startup_window(None, false));
    }

    #[test]
    fn interactive_menu_actions_revoke_startup_install_authority() {
        for id in ["open", "settings", "ritual", "quick"] {
            assert!(menu_starts_interaction(id));
        }
        assert!(!menu_starts_interaction("quit"));
        assert!(!menu_starts_interaction("unknown"));
    }
    #[test]
    fn route_validation() {
        assert!(safe_route("/calendar?day=2026-09-08"));
        for path in ["//evil.test", "/settings/../x", "/unknown", "/mail\\evil"] {
            assert!(!safe_route(path));
        }
    }
    #[test]
    fn tray_settings_routes_are_canonical_and_safe() {
        for path in [DESKTOP_SETTINGS_ROUTE, RITUAL_SETTINGS_ROUTE] {
            assert!(safe_route(path));
            assert!(path.starts_with("/settings?page="));
            assert!(!path.contains("section="));
        }
    }
}
