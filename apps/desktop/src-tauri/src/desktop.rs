use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{Emitter, Manager};
use tokio::sync::{watch, Mutex, Notify};

pub const HOSTED_SERVER: &str = "https://api.nohmi.xyz";
/// The hosted address before December 2026. Its saved server and session carry over once.
pub const LEGACY_HOSTED_SERVER: &str = "https://nohmi-api.coopersully.me";
/// The server name used to key records on this Mac. The hosted service keeps its first name, so
/// preferences and unsent ritual answers survive the move to a new address.
pub fn record_server(server: &str) -> &str {
    if server == HOSTED_SERVER {
        LEGACY_HOSTED_SERVER
    } else {
        server
    }
}
// Attest the discontinued hosted origin while preserving exact matching for direct version skips.
const PREVIOUS_HOSTED_ORIGIN_SHA256: &str =
    "217899aefe97a8c6689a437dd0098be1b3d107bbe4d17f20684d30659b2a874f";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct NotificationSettings {
    pub enabled: bool,
    pub tasks: bool,
    pub reminders: bool,
    pub calendar: bool,
    pub mail: bool,
    pub advance_minutes: u32,
    pub sound: bool,
    pub preview: bool,
    pub quiet_start: Option<String>,
    pub quiet_end: Option<String>,
    pub mail_account_ids: Vec<String>,
    pub calendar_ids: Vec<String>,
}
impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            tasks: true,
            reminders: true,
            calendar: true,
            mail: false,
            advance_minutes: 10,
            sound: true,
            preview: false,
            quiet_start: None,
            quiet_end: None,
            mail_account_ids: vec![],
            calendar_ids: vec![],
        }
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct ActiveCardInteractions {
    pub shake: bool,
    pub sensitivity: String,
    pub snapping: bool,
    pub guides: bool,
    pub auto_lock: bool,
    pub sounds: bool,
    pub volume: f64,
    pub reduced_motion: bool,
    pub respect_focus: bool,
    pub return_cards: bool,
    pub starting_display: String,
    pub anchor: String,
    pub edge_spacing: f64,
    pub remember_positions: bool,
    pub magnet: String,
    pub arrival_volume: f64,
    pub completion_volume: f64,
    pub interaction_volume: f64,
    pub text_scale: String,
    pub title_lines: String,
    pub countdown: String,
}
impl Default for ActiveCardInteractions {
    fn default() -> Self {
        Self {
            shake: true,
            sensitivity: "medium".into(),
            snapping: true,
            guides: true,
            auto_lock: false,
            sounds: true,
            volume: 0.35,
            reduced_motion: false,
            respect_focus: false,
            return_cards: true,
            starting_display: "pointer".into(),
            anchor: "top-right".into(),
            edge_spacing: 12.0,
            remember_positions: true,
            magnet: "eager".into(),
            arrival_volume: 1.0,
            completion_volume: 1.0,
            interaction_volume: 1.0,
            text_scale: "standard".into(),
            title_lines: "one".into(),
            countdown: "minutes".into(),
        }
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopSettings {
    pub server_url: String,
    pub launch_at_login: bool,
    pub pet_enabled: bool,
    pub pet_color: String,
    pub pet_scale: f64,
    pub pet_task_window: String,
    pub pet_reminder_window: String,
    pub pet_finance_window: String,
    pub pet_tasks_include_overdue: bool,
    pub pet_reminders_include_overdue: bool,
    pub pet_show_rituals: bool,
    pub pet_shoo_enabled: bool,
    pub pet_shoo_sensitivity: String,
    pub pet_sleep_enabled: bool,
    pub pet_sleep_after_seconds: f64,
    pub pet_workspaces: Vec<String>,
    pub widget_workspaces: Vec<String>,
    pub active_reminders_enabled: bool,
    pub active_card_interactions: ActiveCardInteractions,
    pub notifications: NotificationSettings,
    /// Lets a due ritual float as a small card on the desktop. Off by default (NOH-59): the menu
    /// bar and Today are the signal, and nothing floats unless the person turns this on.
    pub show_due_rituals: bool,
}
impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            server_url: HOSTED_SERVER.into(),
            launch_at_login: !cfg!(debug_assertions),
            pet_enabled: false,
            pet_color: "#C7D23C".into(),
            pet_scale: 1.0,
            pet_task_window: "today".into(),
            pet_reminder_window: "today".into(),
            pet_finance_window: "month".into(),
            pet_tasks_include_overdue: true,
            pet_reminders_include_overdue: true,
            pet_show_rituals: false,
            pet_shoo_enabled: false,
            pet_shoo_sensitivity: "medium".into(),
            pet_sleep_enabled: true,
            pet_sleep_after_seconds: 3.0,
            pet_workspaces: vec!["tasks".into(), "reminders".into(), "calendar".into()],
            widget_workspaces: vec!["tasks".into(), "reminders".into(), "calendar".into()],
            active_reminders_enabled: true,
            active_card_interactions: ActiveCardInteractions::default(),
            notifications: NotificationSettings::default(),
            show_due_rituals: false,
        }
    }
}
impl DesktopSettings {
    pub fn validate(&mut self) -> Result<(), String> {
        self.server_url = canonical_server(&self.server_url)?;
        if !["low", "medium", "high"].contains(&self.active_card_interactions.sensitivity.as_str())
        {
            return Err("Choose Low, Medium, or High card shake sensitivity.".into());
        }
        if !self.active_card_interactions.volume.is_finite()
            || !(0.0..=1.0).contains(&self.active_card_interactions.volume)
        {
            return Err("Choose a card sound volume between 0% and 100%.".into());
        }
        let cards = &self.active_card_interactions;
        for gain in [
            cards.arrival_volume,
            cards.completion_volume,
            cards.interaction_volume,
        ] {
            if !gain.is_finite() || !(0.0..=1.0).contains(&gain) {
                return Err("Choose card sound levels between 0% and 100%.".into());
            }
        }
        if !cards.edge_spacing.is_finite() || !(0.0..=40.0).contains(&cards.edge_spacing) {
            return Err("Choose card edge spacing between 0 and 40 points.".into());
        }
        if !["gentle", "eager"].contains(&cards.magnet.as_str())
            || !["small", "standard", "large"].contains(&cards.text_scale.as_str())
            || !["one", "two"].contains(&cards.title_lines.as_str())
            || !["minutes", "seconds"].contains(&cards.countdown.as_str())
            || ![
                "top-left",
                "top-center",
                "top-right",
                "center",
                "bottom-left",
                "bottom-center",
                "bottom-right",
            ]
            .contains(&cards.anchor.as_str())
        {
            return Err("Choose supported active card appearance and placement options.".into());
        }
        if !["primary", "pointer"].contains(&cards.starting_display.as_str())
            && !(cards.starting_display.len() == 36
                && cards.starting_display.chars().enumerate().all(|(i, c)| {
                    if [8, 13, 18, 23].contains(&i) {
                        c == '-'
                    } else {
                        c.is_ascii_hexdigit()
                    }
                }))
        {
            return Err("Choose a display or a valid display identifier.".into());
        }
        let windows = ["today", "week", "month", "next7", "next30", "allUpcoming"];
        if !windows.contains(&self.pet_task_window.as_str())
            || !windows.contains(&self.pet_reminder_window.as_str())
        {
            return Err("Choose a supported task or reminder date window.".into());
        }
        if !["today", "week", "month", "last30", "next30"]
            .contains(&self.pet_finance_window.as_str())
        {
            return Err("Choose a supported finance date window.".into());
        }
        if !["low", "medium", "high"].contains(&self.pet_shoo_sensitivity.as_str()) {
            return Err("Choose Low, Medium, or High shoo sensitivity.".into());
        }
        if !self.pet_scale.is_finite() || !(0.5..=2.0).contains(&self.pet_scale) {
            return Err("Choose a pet scale between 50% and 200%.".into());
        }
        if !self.pet_sleep_after_seconds.is_finite()
            || !(1.0..=300.0).contains(&self.pet_sleep_after_seconds)
        {
            return Err("Choose an idle delay between 1 and 300 seconds.".into());
        }
        if !crate::is_hex_color(&self.pet_color) {
            return Err("Choose a six-digit pet color.".into());
        }
        if self
            .pet_workspaces
            .iter()
            .chain(self.widget_workspaces.iter())
            .any(|s| {
                ![
                    "tasks",
                    "reminders",
                    "calendar",
                    "finances",
                    "mail",
                    "goals",
                    "motives",
                ]
                .contains(&s.as_str())
            })
        {
            return Err("Choose a supported workspace.".into());
        }
        if self.notifications.advance_minutes > 1440 {
            return Err("Event notice must be within 24 hours.".into());
        }
        let n = &self.notifications;
        if n.quiet_start.is_some() != n.quiet_end.is_some() {
            return Err("Set both quiet-hours times.".into());
        }
        for time in [&n.quiet_start, &n.quiet_end].into_iter().flatten() {
            let Some((h, m)) = time.split_once(':') else {
                return Err("Use HH:MM for quiet hours.".into());
            };
            if h.len() != 2
                || m.len() != 2
                || h.parse::<u32>().map_or(true, |v| v > 23)
                || m.parse::<u32>().map_or(true, |v| v > 59)
            {
                return Err("Use HH:MM for quiet hours.".into());
            }
        }
        Ok(())
    }
}
fn migrate_hosted_origin(settings: &mut DesktopSettings, previous_origin: &str) -> bool {
    if format!("{:x}", Sha256::digest(settings.server_url.as_bytes())) != previous_origin {
        return false;
    }
    settings.server_url = HOSTED_SERVER.into();
    true
}

pub fn canonical_server(input: &str) -> Result<String, String> {
    let url = url::Url::parse(input.trim()).map_err(|_| "Enter a valid API server URL.")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && loopback))
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use an HTTPS server origin, without credentials or a path. HTTP is allowed for localhost only.".into());
    }
    Ok(url.origin().ascii_serialization())
}
pub fn api_path(path: &str) -> Result<(), String> {
    let pathname = path.split('?').next().unwrap_or("");
    if !pathname.starts_with("/v1/")
        || path.contains(['\\', '#', '\r', '\n'])
        || (pathname.contains('%') && !encoded_ritual_response_path(pathname))
        || pathname.split('/').any(|p| p == ".." || p == ".")
    {
        return Err("Invalid API request path.".into());
    }
    Ok(())
}
fn encoded_ritual_response_path(path: &str) -> bool {
    let parts: Vec<_> = path.split('/').collect();
    if parts.len() != 7
        || parts[1..4] != ["v1", "rituals", "occurrences"]
        || parts[5] != "responses"
        || parts[4].is_empty()
        || !parts[4]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return false;
    }
    crate::ritual::decode_segment(parts[6]).is_ok_and(|step| {
        !step.is_empty()
            && step != "."
            && step != ".."
            && !step
                .chars()
                .any(|c| c.is_control() || matches!(c, '/' | '\\' | '%'))
    })
}

pub struct DesktopState {
    pub settings: Mutex<DesktopSettings>,
    pub settings_path: PathBuf,
    pub generation: AtomicU64,
    pub changed: watch::Sender<u64>,
    pub refresh: Notify,
    pub account_id: Mutex<Option<String>>,
    pub client: reqwest::Client,
    pub deferred_action: Mutex<Option<(std::time::Instant, serde_json::Value)>>,
    pub mail_status: Mutex<Option<String>>,
    pub wallpaper_status: Mutex<Option<String>>,
    pub pending_action: Mutex<Option<serde_json::Value>>,
}
impl DesktopState {
    pub fn load(app: &tauri::AppHandle) -> Result<Self, String> {
        let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let settings_path = dir.join("desktop.json");
        let settings_exist = settings_path.exists();
        let mut settings = if settings_exist {
            serde_json::from_slice::<DesktopSettings>(
                &std::fs::read(&settings_path).map_err(|e| e.to_string())?,
            )
            .map_err(|_| "Desktop settings are damaged. Move desktop.json aside to reset them.")?
        } else {
            DesktopSettings::default()
        };
        if cfg!(debug_assertions) && !settings_exist {
            settings.server_url = option_env!("VITE_API_BASE_URL")
                .unwrap_or("http://localhost:8787")
                .into();
        }
        let legacy = format!("{:x}", Sha256::digest(LEGACY_HOSTED_SERVER.as_bytes()));
        let migrated = migrate_hosted_origin(&mut settings, PREVIOUS_HOSTED_ORIGIN_SHA256)
            || migrate_hosted_origin(&mut settings, &legacy);
        settings.validate()?;
        if migrated {
            let temporary = settings_path.with_extension("tmp");
            std::fs::write(
                &temporary,
                serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?;
            std::fs::rename(temporary, &settings_path).map_err(|e| e.to_string())?;
        }
        Ok(Self {
            settings: Mutex::new(settings),
            settings_path,
            generation: AtomicU64::new(0),
            changed: watch::channel(0).0,
            refresh: Notify::new(),
            account_id: Mutex::new(None),
            pending_action: Mutex::new(None),
            wallpaper_status: Mutex::new(None),
            mail_status: Mutex::new(None),
            deferred_action: Mutex::new(None),
            client: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .map_err(|e| e.to_string())?,
        })
    }
    pub fn invalidate(&self) {
        let g = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        self.changed.send_replace(g);
        self.refresh.notify_one();
    }
}
#[tauri::command]
pub async fn desktop_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let settings = app.state::<DesktopState>().settings.lock().await.clone();
    let native = crate::native::call(&app, serde_json::json!({"op":"status"})).await?;
    let wallpaper_error = app
        .state::<DesktopState>()
        .wallpaper_status
        .lock()
        .await
        .clone();
    Ok(
        serde_json::json!({"settings":settings,"native":native,"hostedServer":HOSTED_SERVER,"wallpaperError":wallpaper_error,"accountId":app.state::<DesktopState>().account_id.lock().await.clone()}),
    )
}
fn server_switch_cleanup(
    old_origin: &str,
    old_account: Option<&str>,
    new_origin: &str,
) -> Vec<serde_json::Value> {
    let mut operations = vec![serde_json::json!({"op":"clear"})];
    if let Some(account) = old_account {
        operations.push(serde_json::json!({"op":"ritual_store_delete","identity":crate::ritual::identity_key(old_origin, account)}));
    }
    operations.push(
        serde_json::json!({"op":"ritual_store_delete","identity":crate::ritual::recovery_key(old_origin)}),
    );
    operations.push(serde_json::json!({"op":"keychain_delete","serverUrl":old_origin}));
    // Switching always starts signed out, including a previously used destination.
    operations.push(serde_json::json!({"op":"keychain_delete","serverUrl":new_origin}));
    if new_origin == HOSTED_SERVER {
        operations
            .push(serde_json::json!({"op":"keychain_delete","serverUrl":LEGACY_HOSTED_SERVER}));
    }
    operations
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsIdentity {
    server_url: String,
    account_id: Option<String>,
}
impl SettingsIdentity {
    fn validate(&self, server: &str, account: Option<&str>) -> Result<(), String> {
        if self.server_url != server || self.account_id.as_deref() != account {
            Err("Your account changed. Reopen desktop settings.".into())
        } else {
            Ok(())
        }
    }
}

#[tauri::command]
pub async fn desktop_save_settings(
    app: tauri::AppHandle,
    settings: DesktopSettings,
    preserve_pet_appearance: Option<bool>,
    expected_identity: SettingsIdentity,
) -> Result<serde_json::Value, String> {
    save_settings(
        app,
        SettingsChange::Replace(
            settings,
            preserve_pet_appearance.unwrap_or(false),
            expected_identity,
        ),
    )
    .await
}
pub async fn disable_pet(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    save_settings(app, SettingsChange::DisablePet).await
}
enum SettingsChange {
    Replace(DesktopSettings, bool, SettingsIdentity),
    DisablePet,
    Appearance(AppearanceEdit),
}
async fn save_settings(
    app: tauri::AppHandle,
    replacement: SettingsChange,
) -> Result<serde_json::Value, String> {
    // Match mutation lock order: ritual fence, then settings/account state.
    let ritual_runtime = app.state::<crate::ritual::RitualRuntime>();
    let _ritual_guard = ritual_runtime.lock.lock().await;
    let expected_identity = match &replacement {
        SettingsChange::Replace(_, _, identity) => Some(identity.clone()),
        _ => None,
    };
    let mut settings = match replacement {
        SettingsChange::Replace(mut settings, preserve_appearance, _) => {
            if preserve_appearance {
                let current = app.state::<DesktopState>().settings.lock().await.clone();
                settings.pet_color = current.pet_color;
                settings.pet_scale = current.pet_scale;
            }
            settings
        }
        SettingsChange::DisablePet => {
            let mut settings = app.state::<DesktopState>().settings.lock().await.clone();
            settings.pet_enabled = false;
            settings
        }
        SettingsChange::Appearance(edit) => {
            let state = app.state::<DesktopState>();
            let mut settings = state.settings.lock().await.clone();
            if settings.server_url != edit.server_url
                || *state.account_id.lock().await != edit.account_id
            {
                return Err("Your account changed. Reopen pet settings.".into());
            }
            let session = crate::native::call(
                &app,
                serde_json::json!({"op":"pet_appearance_session","sessionId":edit.session_id}),
            )
            .await?;
            if session["accepted"] != true {
                return Err("Reopen pet settings to change appearance.".into());
            }
            settings.pet_color = edit.color;
            settings.pet_scale = edit.scale;
            settings
        }
    };
    settings.validate()?;
    let switching =
        app.state::<DesktopState>().settings.lock().await.server_url != settings.server_url;
    if switching {
        crate::ritual::require_synced(&app).await?;
    }
    let state = app.state::<DesktopState>();
    let mut current = state.settings.lock().await;
    if let Some(identity) = expected_identity {
        identity.validate(
            &current.server_url,
            state.account_id.lock().await.as_deref(),
        )?;
    }
    let switched = current.server_url != settings.server_url;
    let old_origin = current.server_url.clone();
    let old_account = match state.account_id.lock().await.clone() {
        Some(account) => Some(account),
        None => crate::ritual::recovery_account(&app, &old_origin).await?,
    };
    let temporary = state.settings_path.with_extension("tmp");
    std::fs::write(
        &temporary,
        serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    // Prepare disk data before changing live state; roll the native layer back on commit failure.
    if let Err(error) = crate::native::call(
        &app,
        serde_json::json!({"op":"configure","settings":settings}),
    )
    .await
    {
        let _ = crate::native::call(
            &app,
            serde_json::json!({"op":"configure","settings":*current}),
        )
        .await;
        let _ = std::fs::remove_file(&temporary);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&temporary, &state.settings_path) {
        let _ = crate::native::call(
            &app,
            serde_json::json!({"op":"configure","settings":*current}),
        )
        .await;
        return Err(error.to_string());
    }
    if switched {
        state.invalidate();
        crate::ritual::hide(&app).await;
        *state.account_id.lock().await = None;
        crate::menu_bar::forget(&app);
        *state.pending_action.lock().await = None;
        *state.deferred_action.lock().await = None;
        for operation in
            server_switch_cleanup(&old_origin, old_account.as_deref(), &settings.server_url)
        {
            if !cfg!(target_os = "macos")
                && operation["op"]
                    .as_str()
                    .is_some_and(|op| op.starts_with("ritual_"))
            {
                continue;
            }
            if let Err(error) = crate::native::call(&app, operation).await {
                // Never publish a destination whose old private state could not
                // be purged. Completed deletions stay deleted; restoring the old
                // origin can require signing in again, but never restores secrets.
                std::fs::write(
                    &temporary,
                    serde_json::to_vec_pretty(&*current).map_err(|e| e.to_string())?,
                )
                .map_err(|e| e.to_string())?;
                std::fs::rename(&temporary, &state.settings_path).map_err(|e| e.to_string())?;
                let _ = crate::native::call(
                    &app,
                    serde_json::json!({"op":"configure","settings":*current}),
                )
                .await;
                let _ = app.emit("desktop-session-invalidated", ());
                return Err(format!("Could not clear the previous desktop session. The previous server remains selected; sign in again if needed. {error}"));
            }
        }
    }
    if !switched {
        if let Some(account) = state.account_id.lock().await.as_deref() {
            if let Err(error) = crate::preferences::save(&state.settings_path, &settings, account) {
                // The profile commits last; a failed profile rename leaves its old value intact.
                std::fs::write(
                    &temporary,
                    serde_json::to_vec_pretty(&*current).map_err(|e| e.to_string())?,
                )
                .map_err(|e| e.to_string())?;
                std::fs::rename(&temporary, &state.settings_path).map_err(|e| e.to_string())?;
                let _ = crate::native::call(
                    &app,
                    serde_json::json!({"op":"configure","settings":*current}),
                )
                .await;
                return Err(error);
            }
        }
    }
    *current = settings;
    drop(current);
    state.invalidate();
    // Show or hide a resting ritual card at once when "Show due rituals on the desktop" changes.
    app.state::<crate::ritual::RitualRuntime>()
        .refresh
        .notify_one();
    app.emit(
        "desktop-settings-changed",
        serde_json::json!({"serverChanged":switched}),
    )
    .map_err(|e| e.to_string())?;
    desktop_settings(app.clone()).await
}
#[tauri::command]
pub async fn desktop_native_action(
    app: tauri::AppHandle,
    action: String,
) -> Result<serde_json::Value, String> {
    if ![
        "request_focus_permission",
        "request_notification_permission",
        "request_accessibility_permission",
        "test_notification",
        "reset_pet_position",
        "quick_access",
        "open_notification_settings",
        "open_login_settings",
    ]
    .contains(&action.as_str())
    {
        return Err("Unsupported desktop action.".into());
    }
    crate::native::call(&app, serde_json::json!({"op":action})).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn settings_writes_require_the_original_server_and_account() {
        let identity: SettingsIdentity =
            serde_json::from_str(r#"{"serverUrl":"https://example.com","accountId":"account-a"}"#)
                .unwrap();
        assert!(identity
            .validate("https://example.com", Some("account-a"))
            .is_ok());
        assert!(identity
            .validate("https://other.example.com", Some("account-a"))
            .is_err());
        assert!(identity
            .validate("https://example.com", Some("account-b"))
            .is_err());
        assert!(identity.validate("https://example.com", None).is_err());
        let signed_out = SettingsIdentity {
            server_url: identity.server_url,
            account_id: None,
        };
        assert!(signed_out.validate("https://example.com", None).is_ok());
        assert!(signed_out
            .validate("https://example.com", Some("account-a"))
            .is_err());
    }
    #[test]
    fn appearance_edits_validate_revision_and_native_values() {
        let mut edit = AppearanceEdit {
            server_url: "https://example.com".into(),
            account_id: None,
            session_id: "session".into(),
            revision: 1,
            color: "#FFFFFF".into(),
            scale: 1.0,
        };
        assert!(edit.validate().is_ok());
        for revision in [0, i32::MAX as u64 + 1] {
            edit.revision = revision;
            assert!(edit.validate().is_err());
        }
        edit.revision = 1;
        for color in ["red", "#fff", "#GGGGGG"] {
            edit.color = color.into();
            assert!(edit.validate().is_err());
        }
        edit.color = "#000000".into();
        edit.scale = f64::NAN;
        assert!(edit.validate().is_err());
        edit.scale = 1.0;
        edit.session_id.clear();
        assert!(edit.validate().is_err());
    }
    #[test]
    fn shoo_preferences_default_and_validate() {
        let mut settings: DesktopSettings = serde_json::from_str("{}").unwrap();
        assert!(!settings.pet_shoo_enabled);
        assert_eq!(settings.pet_shoo_sensitivity, "medium");
        settings.pet_shoo_sensitivity = "unknown".into();
        assert!(settings.validate().is_err());
        for sensitivity in ["low", "medium", "high"] {
            settings.pet_shoo_sensitivity = sensitivity.into();
            assert!(settings.validate().is_ok());
        }
    }
    #[test]
    fn sleep_preferences_default_and_validate() {
        let mut settings: DesktopSettings = serde_json::from_str("{}").unwrap();
        assert!(settings.pet_sleep_enabled);
        assert_eq!(settings.pet_sleep_after_seconds, 3.0);
        for delay in [0.0, -1.0, 301.0, f64::NAN, f64::INFINITY] {
            settings.pet_sleep_after_seconds = delay;
            assert!(settings.validate().is_err());
        }
        settings.pet_sleep_after_seconds = 60.0;
        settings.pet_sleep_enabled = false;
        settings.validate().unwrap();
        let restored: DesktopSettings =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert!(!restored.pet_sleep_enabled);
        assert_eq!(restored.pet_sleep_after_seconds, 60.0);
    }
    #[test]
    fn pet_scale_defaults_and_rejects_unsafe_sizes() {
        let mut settings: DesktopSettings = serde_json::from_str("{}").unwrap();
        assert_eq!(settings.pet_scale, 1.0);
        for scale in [0.5, 1.0, 2.0] {
            settings.pet_scale = scale;
            assert!(settings.validate().is_ok());
        }
        for scale in [0.49, 2.01, f64::NAN, f64::INFINITY] {
            settings.pet_scale = scale;
            assert!(settings.validate().is_err());
        }
    }
    #[test]
    fn a_version_skip_rewrites_only_the_exact_verified_hosted_origin() {
        let origin = "https://previous-hosted.example.test";
        let approved = format!("{:x}", Sha256::digest(origin.as_bytes()));
        let mut initial = DesktopSettings::default();
        initial.server_url = origin.into();
        assert!(migrate_hosted_origin(&mut initial, &approved));
        assert_eq!(initial.server_url, HOSTED_SERVER);
        assert!(!migrate_hosted_origin(&mut initial, &approved));
        initial.server_url = format!("{origin}.invalid");
        assert!(!migrate_hosted_origin(&mut initial, &approved));
        assert_eq!(initial.server_url, format!("{origin}.invalid"));
    }
    #[test]
    fn choosing_the_hosted_server_also_forgets_the_session_from_its_previous_address() {
        let forgets = |server: &str| {
            server_switch_cleanup("https://old.test", None, server).contains(
                &serde_json::json!({"op":"keychain_delete","serverUrl":LEGACY_HOSTED_SERVER}),
            )
        };
        assert!(forgets(HOSTED_SERVER));
        assert!(!forgets("https://new.test"));
        // Hosted records keep their first name, so leaving the hosted service must delete that one.
        let left = server_switch_cleanup(HOSTED_SERVER, Some("account"), "https://new.test");
        for identity in [
            format!("{LEGACY_HOSTED_SERVER}|account"),
            format!("recovery|{LEGACY_HOSTED_SERVER}"),
        ] {
            assert!(
                left.contains(&serde_json::json!({"op":"ritual_store_delete","identity":identity}))
            );
        }
    }

    #[test]
    fn server_origins_are_canonical_and_transport_safe() {
        assert_eq!(
            DesktopSettings::default().server_url,
            "https://api.nohmi.xyz"
        );
        assert_eq!(
            canonical_server("https://EXAMPLE.com:443/").unwrap(),
            "https://example.com"
        );
        for value in [
            "http://example.com",
            "https://user:pass@example.com",
            "https://example.com/v1",
            "https://example.com?key=secret",
            "file:///tmp/api",
            "https://example.com/#x",
        ] {
            assert!(canonical_server(value).is_err(), "accepted {value}");
        }
        assert_eq!(
            canonical_server("http://127.0.0.1:8787").unwrap(),
            "http://127.0.0.1:8787"
        );
        assert!(canonical_server("http://[::1]:8787").is_ok());
    }
    #[test]
    fn relative_paths_cannot_escape_the_api_origin() {
        for path in [
            "https://evil.test/v1/me",
            "//evil.test/v1/me",
            "/v1/../me",
            "/v1/%2e%2e/me",
            "/v1/\\evil",
            "/v1/me#fragment",
        ] {
            assert!(api_path(path).is_err(), "accepted {path}");
        }
        assert!(api_path("/v1/tasks?completed=false").is_ok());
    }
    #[test]
    fn server_switch_purges_old_private_state_before_destination_credential() {
        let operations =
            server_switch_cleanup("https://old.test", Some("account"), "https://new.test");
        assert_eq!(
            operations,
            vec![
                serde_json::json!({"op":"clear"}),
                serde_json::json!({"op":"ritual_store_delete","identity":"https://old.test|account"}),
                serde_json::json!({"op":"ritual_store_delete","identity":"recovery|https://old.test"}),
                serde_json::json!({"op":"keychain_delete","serverUrl":"https://old.test"}),
                serde_json::json!({"op":"keychain_delete","serverUrl":"https://new.test"}),
            ]
        );
        let signed_out = server_switch_cleanup("https://old.test", None, "https://new.test");
        assert_eq!(signed_out.len(), 4);
        assert!(signed_out
            .iter()
            .all(|operation| operation["identity"] != "https://old.test|account"));
    }

    #[test]
    fn ritual_response_paths_allow_safe_encoded_ids_only() {
        for id in ["wake%20time", "%E2%98%80", "plus%2Bsign"] {
            assert!(api_path(&format!("/v1/rituals/occurrences/123-ab/responses/{id}")).is_ok());
        }
        for id in [
            "%2e%2e", "%2e", "%2F", "%5C", "%00", "%0A", "%25", "%FF", "%",
        ] {
            assert!(
                api_path(&format!("/v1/rituals/occurrences/123-ab/responses/{id}")).is_err(),
                "accepted {id}"
            );
        }
        assert!(api_path("/v1/tasks/%E2%98%80").is_err());
        assert!(api_path("/v1/rituals/occurrences/%2e%2e/responses/okay").is_err());
        assert!(api_path("/v1/rituals/occurrences/123/responses/x%20y/extra").is_err());
    }

    #[test]
    fn preferences_reject_invalid_color_and_partial_quiet_hours() {
        let mut value = DesktopSettings::default();
        value.pet_color = "red".into();
        assert!(value.validate().is_err());
        value.pet_color = "#123456".into();
        value.notifications.quiet_start = Some("22:00".into());
        assert!(value.validate().is_err());
        value.notifications.quiet_end = Some("08:00".into());
        assert!(value.validate().is_ok());
    }
}

#[tauri::command]
pub async fn desktop_take_action(app: tauri::AppHandle) -> Option<serde_json::Value> {
    let state = app.state::<DesktopState>();
    let value = state.pending_action.lock().await.take()?;
    if !crate::today_menu::is_scoped_open(&value) {
        return Some(value);
    }
    let settings = state.settings.lock().await;
    let account = state.account_id.lock().await;
    crate::today_menu::current_open(&value, &settings.server_url, account.as_deref())
}

#[tauri::command]
pub async fn desktop_preview_pet_scale(app: tauri::AppHandle, scale: f64) -> Result<(), String> {
    if !scale.is_finite() || !(0.5..=2.0).contains(&scale) {
        return Err("Invalid pet scale.".into());
    }
    crate::native::call(
        &app,
        serde_json::json!({"op":"preview_pet_scale","scale":scale}),
    )
    .await?;
    Ok(())
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppearanceEdit {
    server_url: String,
    account_id: Option<String>,
    session_id: String,
    revision: u64,
    color: String,
    scale: f64,
}
impl AppearanceEdit {
    fn validate(&self) -> Result<(), String> {
        let mut settings = DesktopSettings {
            pet_color: self.color.clone(),
            pet_scale: self.scale,
            ..Default::default()
        };
        settings.validate()?;
        if self.session_id.is_empty()
            || self.session_id.len() > 64
            || self.revision == 0
            || self.revision > i32::MAX as u64
        {
            return Err("Invalid appearance session.".into());
        }
        Ok(())
    }
}
#[tauri::command]
pub async fn desktop_begin_pet_appearance(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Open pet settings to change appearance.".into());
    }
    let runtime = app.state::<crate::ritual::RitualRuntime>();
    let _guard = runtime.lock.lock().await;
    let state = app.state::<DesktopState>();
    let settings = state.settings.lock().await;
    let account = state.account_id.lock().await;
    let mut value =
        crate::native::call(&app, serde_json::json!({"op":"begin_pet_appearance"})).await?;
    value["serverUrl"] = serde_json::json!(settings.server_url);
    value["accountId"] = serde_json::json!(*account);
    Ok(value)
}
#[tauri::command]
pub async fn desktop_preview_pet_appearance(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    edit: AppearanceEdit,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Open pet settings to change appearance.".into());
    }
    edit.validate()?;
    let state = app.state::<DesktopState>();
    let settings = state.settings.lock().await;
    let account = state.account_id.lock().await;
    if settings.server_url != edit.server_url || *account != edit.account_id {
        return Err("Your account changed. Reopen pet settings.".into());
    }
    crate::native::call(&app, serde_json::json!({"op":"preview_pet_appearance","sessionId":edit.session_id,"revision":edit.revision,"color":edit.color,"scale":edit.scale})).await?;
    Ok(())
}
#[tauri::command]
pub async fn desktop_save_pet_appearance(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    edit: AppearanceEdit,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Open pet settings to change appearance.".into());
    }
    edit.validate()?;
    let result = save_settings(app.clone(), SettingsChange::Appearance(edit.clone())).await?;
    crate::native::call(&app, serde_json::json!({"op":"finish_pet_appearance","sessionId":edit.session_id,"revision":edit.revision})).await?;
    Ok(result)
}
