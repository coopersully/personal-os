use crate::{
    desktop::DesktopState,
    transport::{send, ApiRequest},
};
use serde_json::{json, Value};
use std::{collections::HashMap, future::Future, sync::atomic::Ordering};
use tauri::Manager;
pub(crate) async fn get(app: &tauri::AppHandle, server: &str, path: &str) -> Result<Value, String> {
    let response = send(
        app,
        ApiRequest {
            server_url: server.into(),
            path: path.into(),
            method: "GET".into(),
            body: None,
            expected_account_id: None,
        },
    )
    .await?;
    if response.status != 200 {
        return Err(format!("API returned HTTP {}", response.status));
    }
    serde_json::from_str(&response.body).map_err(|_| "Invalid API response".into())
}
pub fn daily_brief(response: &Value) -> Result<&Value, String> {
    response
        .get("brief")
        .filter(|b| b["timeZone"].is_string() && b["generatedAt"].is_string())
        .ok_or("The server returned an invalid daily brief".into())
}
/// The Today glance (`/v1/today/glance`, version 1) for the widget and menu bar. Any other version
/// is left out rather than handed to a native decoder that cannot read it.
pub fn today_glance(response: &Value) -> Option<Value> {
    let mut glance = response.get("glance")?.clone();
    if glance["version"] != 1
        || !glance["verdict"]["kind"].is_string()
        || !glance["verdict"]["count"].is_u64()
        || !glance["timeZone"].is_string()
        || !glance["generatedAt"].is_string()
        || !glance["needsYou"].is_array()
        || !glance["checklist"].is_array()
        || !glance["sources"].is_array()
        || !glance["agentConnected"].is_boolean()
        || !glance["handledCount"].is_u64()
    {
        return None;
    }
    // The general glance can contain private titles and locations. Calendar's redacted
    // answer is the only event source for the companion's ambient briefing.
    glance["nextEvent"] = Value::Null;
    Some(glance)
}

/// Only a successfully published snapshot can supply a fallback, including on a full
/// refresh failure. A new session on the same server and account is a different owner.
struct PublishedSnapshot {
    generation: u64,
    value: Value,
}
impl PublishedSnapshot {
    fn belongs_to(&self, server: &str, account: &str, generation: u64) -> bool {
        self.generation == generation
            && self.value["serverUrl"] == server
            && self.value["accountId"] == account
    }
}

fn choose_glance(
    fresh: Option<Value>,
    last: Option<&PublishedSnapshot>,
    server: &str,
    account: &str,
    generation: u64,
) -> Option<(Value, bool)> {
    if let Some(glance) = fresh {
        return Some((glance, false));
    }
    let previous = last.filter(|s| s.belongs_to(server, account, generation))?;
    Some((previous.value.get("todayGlance")?.clone(), true))
}
fn finance_summary(response: &Value) -> Option<String> {
    let budgets = response["budgets"].as_array()?;
    if budgets.is_empty() {
        return Some("No budgets set for this month".into());
    }
    let mut currencies = std::collections::BTreeMap::<String, (f64, f64)>::new();
    for row in budgets {
        let currency = row["budget"]["currency"].as_str().unwrap_or("USD");
        let entry = currencies.entry(currency.into()).or_default();
        entry.0 += row["spent"].as_f64()?;
        entry.1 += row["remaining"].as_f64()?;
    }
    Some(
        currencies
            .iter()
            .map(|(currency, (spent, remaining))| {
                format!("{currency} {spent:.2} spent · {remaining:.2} left")
            })
            .collect::<Vec<_>>()
            .join("; "),
    )
}
async fn upcoming_reminders<F, R>(generated_at: &str, mut fetch: F) -> Result<Vec<Value>, String>
where
    F: FnMut(String) -> R,
    R: Future<Output = Result<Value, String>>,
{
    let from = chrono::DateTime::parse_from_rfc3339(generated_at)
        .map_err(|_| "Invalid daily brief timestamp")?;
    let through = from
        .checked_add_signed(chrono::Duration::days(7))
        .ok_or("Invalid reminder scheduling horizon")?;
    let mut reminders = Vec::new();
    let mut cursor: Option<String> = None;
    let mut seen = std::collections::HashSet::new();
    // Bound the refresh without silently publishing a partial scheduling projection.
    for _ in 0..10 {
        let path = {
            let mut query = url::form_urlencoded::Serializer::new(String::new());
            query.append_pair("completed", "false");
            query.append_pair("dueAfter", &from.to_rfc3339());
            query.append_pair("dueBefore", &through.to_rfc3339());
            query.append_pair("limit", "100");
            if let Some(ref cursor) = cursor {
                query.append_pair("cursor", cursor);
            }
            format!("/v1/reminders?{}", query.finish())
        };
        let page = fetch(path).await?;
        reminders.extend(
            page["items"]
                .as_array()
                .ok_or("Invalid reminder response")?
                .iter()
                .cloned(),
        );
        match page.get("nextCursor") {
            Some(Value::Null) => return Ok(reminders),
            Some(Value::String(next)) if !next.is_empty() && seen.insert(next.clone()) => {
                cursor = Some(next.clone());
            }
            _ => return Err("Invalid reminder pagination cursor".into()),
        }
    }
    Err("Too many reminders in the desktop scheduling horizon".into())
}
fn calendar_account_emails(calendars: &Value, accounts: &Value) -> HashMap<String, String> {
    calendars["calendars"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|calendar| {
            let calendar_id = calendar["id"].as_str()?;
            let account_id = calendar["accountId"].as_str()?;
            let email = accounts["accounts"]
                .as_array()?
                .iter()
                .find(|account| account["id"].as_str() == Some(account_id))?["email"]
                .as_str()?
                .trim();
            (!email.is_empty()).then(|| (calendar_id.to_string(), email.to_string()))
        })
        .collect()
}
fn declined_by_calendar_account(event: &Value, emails: &HashMap<String, String>) -> bool {
    let Some(email) = event["calendarId"].as_str().and_then(|id| emails.get(id)) else {
        return false;
    };
    event["attendees"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|attendee| {
            attendee["response"] == "declined"
                && attendee["email"]
                    .as_str()
                    .is_some_and(|value| value.trim().eq_ignore_ascii_case(email))
        })
}
/// The calendar today answer (`GET /v1/calendars/today?privacy=redacted`), reduced to what the
/// Calendar now widget shows. The API owns next, free time and the day checks; this only picks
/// fields, so private events stay "Busy" and nothing is recomputed on the desktop.
pub fn calendar_now(response: &Value) -> Option<Value> {
    let today = response.get("today")?;
    let text = |value: &Value| value.as_str().map(|s| json!(s));
    let busy_only = |event: &Value| {
        event["visibility"] == "private"
            || !event["blockSourceEventId"].is_null()
            || !event["blockMode"].is_null()
    };
    let occurrence = |item: &Value| -> Option<Value> {
        let event = &item["event"];
        let starts = item["startsAt"].as_str()?;
        // Fail closed if a server returns full details despite the redacted request.
        let title = if busy_only(event) {
            "Busy"
        } else {
            event["title"].as_str()?
        };
        Some(json!({
            "id": format!("{}|{}", event["id"].as_str()?, starts),
            "title": title.chars().take(240).collect::<String>(),
            "startsAt": starts,
            "endsAt": text(&item["endsAt"])?,
            "countsAsNext": item["countsAsNext"].as_bool().unwrap_or(true),
        }))
    };
    let occurrences = |key: &str| -> Option<Vec<Value>> {
        today[key]
            .as_array()?
            .iter()
            .take(50)
            .map(occurrence)
            .collect()
    };
    let next = match &today["next"] {
        Value::Null => Value::Null,
        next => {
            let mut value = occurrence(&next["occurrence"])?;
            if !busy_only(&next["occurrence"]["event"]) {
                value["joinUrl"] = next["joinUrl"]
                    .as_str()
                    .map_or(Value::Null, |url| json!(url));
            }
            value
        }
    };
    // Older servers have no coverage. Keep events, but never publish their capacity
    // or day checks to widget versions that don't know how to gate them.
    let evidence = &today["freeTime"]["coverage"];
    let complete = evidence["complete"].as_bool();
    let coverage = complete.map(|complete| {
        let reasons: Vec<_> = evidence["reasons"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter(|reason| {
                matches!(
                    *reason,
                    "no_source" | "disconnected" | "stale" | "recurrence_unresolved"
                )
            })
            .collect();
        json!({"complete": complete, "reasons": reasons})
    });
    let (free_blocks, meals, overload) = if complete == Some(true) {
        let free_blocks = today["freeTime"]["blocks"]
            .as_array()?
            .iter()
            .take(50)
            .map(|block| {
                Some(json!({
                    "startsAt": text(&block["startsAt"])?,
                    "endsAt": text(&block["endsAt"])?,
                    "minutes": block["minutes"].as_i64()?,
                }))
            })
            .collect::<Option<Vec<_>>>()?;
        let meals = today["checks"]["meals"]
            .as_array()?
            .iter()
            .map(|meal| {
                Some(json!({
                    "meal": text(&meal["meal"])?,
                    "endsAt": text(&meal["window"]["endsAt"])?,
                    "hasRoom": meal["hasRoom"].as_bool()?,
                }))
            })
            .collect::<Option<Vec<_>>>()?;
        let overload = match &today["checks"]["overload"] {
            Value::Null => Value::Null,
            span => json!({
                "startsAt": text(&span["startsAt"])?,
                "endsAt": text(&span["endsAt"])?,
                "minutes": span["minutes"].as_i64()?,
            }),
        };
        (free_blocks, meals, overload)
    } else {
        (Vec::new(), Vec::new(), Value::Null)
    };
    Some(json!({
        "generatedAt": text(&today["generatedAt"])?,
        "timeZone": text(&today["timeZone"])?,
        "date": text(&today["date"])?,
        "next": next,
        "happeningNow": occurrences("happeningNow")?,
        "later": occurrences("later")?,
        "coverage": coverage,
        "freeBlocks": free_blocks,
        "meals": meals,
        "overload": overload,
        "nothingLeft": today["nothingLeft"].as_bool()?,
    }))
}
pub fn snapshot(
    brief: &Value,
    account_id: &str,
    server: &str,
    finance: Option<String>,
    upcoming: &[Value],
    calendar_emails: &HashMap<String, String>,
    calendar_today: Option<Value>,
) -> Value {
    let mut reminders = Vec::<Value>::new();
    for key in ["today", "overdue"] {
        for item in brief[key].as_array().into_iter().flatten() {
            if !reminders.iter().any(|r| r["id"] == item["id"]) {
                reminders.push(item.clone());
            }
        }
    }
    for item in upcoming {
        if let Some(existing) = reminders.iter_mut().find(|r| r["id"] == item["id"]) {
            *existing = item.clone();
        } else {
            reminders.push(item.clone());
        }
    }
    let mut events = Vec::<Value>::new();
    for key in ["now", "laterToday", "allDay", "tomorrow"] {
        for item in brief[key].as_array().into_iter().flatten() {
            if !declined_by_calendar_account(item, calendar_emails)
                && !events.iter().any(|r| r["id"] == item["id"])
            {
                events.push(item.clone());
            }
        }
    }
    fn fields(items: &[Value], keys: &[&str]) -> Vec<Value> {
        items
            .iter()
            .map(|item| {
                Value::Object(
                    keys.iter()
                        .map(|key| (key.to_string(), item[*key].clone()))
                        .collect(),
                )
            })
            .collect()
    }
    let tasks = fields(
        brief["tasks"].as_array().map(Vec::as_slice).unwrap_or(&[]),
        &[
            "id",
            "title",
            "dueAt",
            "scheduledAt",
            "revision",
            "status",
            "lifecycle",
            "completedAt",
        ],
    );
    let reminders = fields(
        &reminders,
        &["id", "title", "dueAt", "completedAt", "updatedAt"],
    );
    let events = fields(
        &events,
        &[
            "id",
            "title",
            "startsAt",
            "endsAt",
            "allDay",
            "conferenceUrl",
            "calendarId",
            "provider",
            "status",
        ],
    );
    json!({"schemaVersion":1,"serverUrl":server,"accountId":account_id,"generatedAt":brief["generatedAt"],"timeZone":brief["timeZone"],"tasks":tasks,"reminders":reminders,"events":events,"financeSummary":finance,"calendarToday":calendar_today,"stale":false})
}
pub async fn run(app: tauri::AppHandle) {
    let mut last: Option<PublishedSnapshot> = None;
    let mut delay = 1u64;
    loop {
        let state = app.state::<DesktopState>();
        let (settings, generation) = {
            let settings = state.settings.lock().await;
            (settings.clone(), state.generation.load(Ordering::SeqCst))
        };
        let work = async {
            let me = get(&app, &settings.server_url, "/v1/me").await?;
            let account = me["user"]["id"].as_str().ok_or("Not signed in")?;
            crate::lifecycle::resume_deferred(&app).await;
            let response = get(&app, &settings.server_url, "/v1/daily-brief").await?;
            let brief = daily_brief(&response)?;
            let upcoming = if settings.notifications.enabled && settings.notifications.reminders {
                let app = &app;
                let server = &settings.server_url;
                upcoming_reminders(
                    brief["generatedAt"]
                        .as_str()
                        .ok_or("Invalid daily brief timestamp")?,
                    |path| async move { get(app, server, &path).await },
                )
                .await?
            } else {
                Vec::new()
            };
            let has_attendees = ["now", "laterToday", "allDay", "tomorrow"]
                .iter()
                .any(|key| {
                    brief[*key].as_array().into_iter().flatten().any(|event| {
                        event["attendees"]
                            .as_array()
                            .is_some_and(|attendees| !attendees.is_empty())
                    })
                });
            let calendar_emails = if has_attendees {
                let calendars = get(&app, &settings.server_url, "/v1/calendars").await?;
                let accounts = get(&app, &settings.server_url, "/v1/connectors").await?;
                calendar_account_emails(&calendars, &accounts)
            } else {
                HashMap::new()
            };
            let finance = if settings
                .pet_workspaces
                .iter()
                .chain(settings.widget_workspaces.iter())
                .any(|w| w == "finances")
            {
                match get(&app, &settings.server_url, "/v1/finances/budgets/status").await {
                    Ok(data) => finance_summary(&data),
                    Err(_) => Some("Budget status unavailable".into()),
                }
            } else {
                None
            };
            let fresh = match get(&app, &settings.server_url, "/v1/today/glance").await {
                Ok(response) => today_glance(&response),
                Err(_) => None,
            };
            let glance = choose_glance(
                fresh,
                last.as_ref(),
                &settings.server_url,
                account,
                generation,
            );
            // A failed or malformed read leaves the widget without a calendar answer, which it
            // shows as unavailable rather than as an empty day.
            let calendar_today = if settings.widget_workspaces.iter().any(|w| w == "calendar") {
                get(
                    &app,
                    &settings.server_url,
                    "/v1/calendars/today?privacy=redacted",
                )
                .await
                .ok()
                .as_ref()
                .and_then(calendar_now)
            } else {
                None
            };
            let mut value = snapshot(
                brief,
                account,
                &settings.server_url,
                finance,
                &upcoming,
                &calendar_emails,
                calendar_today,
            );
            if let Some((ref glance, reused)) = glance {
                value["todayGlance"] = glance.clone();
                // Only the glance is behind; tasks, reminders and events in this snapshot are fresh.
                value["todayGlanceStale"] = json!(reused);
            }
            let publication = state.settings.lock().await;
            if state.generation.load(Ordering::SeqCst) != generation
                || publication.server_url != settings.server_url
                || state.account_id.lock().await.as_deref() != Some(account)
            {
                return Err("Account changed".into());
            }
            crate::native::call(&app, json!({"op":"snapshot","snapshot":value})).await?;
            crate::menu_bar::save(
                &settings.server_url,
                account,
                value.get("calendarToday").filter(|v| !v.is_null()),
                false,
            );
            last = Some(PublishedSnapshot { generation, value });
            drop(publication);
            crate::menu_bar::refresh(&app).await;
            if settings.notifications.enabled && settings.notifications.mail {
                let result = poll_mail(&app, &settings.server_url, account, generation).await;
                let _transition = state.settings.lock().await;
                if state.generation.load(Ordering::SeqCst) == generation {
                    *state.mail_status.lock().await = result.err();
                }
            }
            let wallpaper_revision = crate::wallpaper::settings_revision();
            if let Err(error) =
                crate::wallpaper_schedule::refresh(&app, &settings.server_url, account, generation)
                    .await
            {
                let current_settings = state.settings.lock().await;
                if state.generation.load(Ordering::SeqCst) == generation
                    && current_settings.server_url == settings.server_url
                    && crate::wallpaper::settings_revision() == wallpaper_revision
                {
                    let mut status = state.wallpaper_status.lock().await;
                    *status = Some(error);
                }
            }
            Ok::<(), String>(())
        }
        .await;
        if work.is_err() {
            let publication = state.settings.lock().await;
            if let Some(previous) = &mut last {
                let account = state.account_id.lock().await.clone();
                if state.generation.load(Ordering::SeqCst) == generation
                    && account.as_deref().is_some_and(|id| {
                        previous.belongs_to(&publication.server_url, id, generation)
                    })
                {
                    let value = &mut previous.value;
                    value["stale"] = json!(true);
                    let _ =
                        crate::native::call(&app, json!({"op":"snapshot","snapshot":value})).await;
                    crate::menu_bar::save(
                        &publication.server_url,
                        value["accountId"].as_str().unwrap_or(""),
                        value.get("calendarToday").filter(|v| !v.is_null()),
                        true,
                    );
                } else {
                    last = None;
                    crate::menu_bar::save("", "", None, false);
                }
            }
            delay = (delay * 2).clamp(15, 300);
        } else {
            let jitter = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .subsec_nanos() as u64
                % 11;
            delay = 60 + jitter;
        }
        tokio::select! {_=tokio::time::sleep(std::time::Duration::from_secs(delay))=>{},_=state.refresh.notified()=>{}}
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_reused_glance_is_flagged_and_never_crosses_accounts() {
        let old = json!({"version":1,"generatedAt":"old"});
        let new = json!({"version":1,"generatedAt":"new"});
        let mut last = PublishedSnapshot {
            generation: 7,
            value: json!({"serverUrl":"https://one.test","accountId":"a","todayGlance":old}),
        };
        let choose = |server, account, generation| {
            choose_glance(None, Some(&last), server, account, generation)
        };
        assert_eq!(choose("https://one.test", "a", 7), Some((old, true)));
        assert_eq!(choose("https://two.test", "a", 7), None);
        assert_eq!(choose("https://one.test", "b", 7), None);
        assert_eq!(choose("https://one.test", "a", 8), None);
        assert_eq!(choose_glance(None, None, "https://one.test", "a", 7), None);
        assert_eq!(
            choose_glance(Some(new.clone()), Some(&last), "https://one.test", "a", 7),
            Some((new, false))
        );
        last.value.as_object_mut().unwrap().remove("todayGlance");
        assert_eq!(
            choose_glance(None, Some(&last), "https://one.test", "a", 7),
            None
        );
    }
    #[test]
    fn today_glance_requires_version_one() {
        let glance = json!({"version":1,"verdict":{"kind":"clear","count":0,"lastCheckedAt":null},
            "needsYou":[],"checklist":[],"sources":[],"handledCount":0,"agentConnected":false,
            "nextEvent":{"title":"Private visit","location":"Clinic"},
            "timeZone":"America/New_York","generatedAt":"2026-12-07T14:58:00Z","future":true});
        let safe = today_glance(&json!({"glance":glance})).unwrap();
        assert!(safe["nextEvent"].is_null());
        let mut malformed = glance.clone();
        malformed["sources"] = Value::Null;
        assert!(today_glance(&json!({"glance":malformed})).is_none());
        assert_eq!(
            today_glance(&json!({ "glance": glance })).unwrap()["future"],
            true
        );
        let mut newer = glance.clone();
        newer["version"] = json!(2);
        assert!(today_glance(&json!({ "glance": newer })).is_none());
        assert!(today_glance(&glance).is_none());
        assert!(today_glance(&json!({"glance":{"version":1}})).is_none());
    }
    #[test]
    fn requires_real_api_envelope() {
        let response =
            json!({"brief":{"timeZone":"America/New_York","generatedAt":"2026-09-08T12:00:00Z"}});
        assert_eq!(
            daily_brief(&response).unwrap()["timeZone"],
            "America/New_York"
        );
        assert!(daily_brief(&response["brief"]).is_err());
        assert!(daily_brief(&json!({"brief":{}})).is_err());
    }
    #[test]
    fn finance_keeps_currencies_separate() {
        let value = json!({"budgets":[{"budget":{"currency":"USD"},"spent":15,"remaining":85},{"budget":{"currency":"EUR"},"spent":5,"remaining":20}]});
        assert_eq!(
            finance_summary(&value).unwrap(),
            "EUR 5.00 spent · 20.00 left; USD 15.00 spent · 85.00 left"
        );
    }
    #[test]
    fn checklist_preserves_reservation_and_completion_versions_without_notes() {
        let at = "2026-12-12T15:00:00Z";
        let value = snapshot(
            &json!({
                "tasks":[{"id":"a","scheduledAt":at,"revision":4,"lifecycle":"open","notes":"private"}],
                "today":[{"id":"a","updatedAt":at,"notes":"private"}]
            }),
            "user",
            "https://api.test",
            None,
            &[],
            &HashMap::new(),
            None,
        );
        assert_eq!(value["tasks"][0]["scheduledAt"], at);
        assert_eq!(value["tasks"][0]["revision"], 4);
        assert_eq!(value["tasks"][0]["lifecycle"], "open");
        assert_eq!(value["reminders"][0]["updatedAt"], at);
        assert!(!value.to_string().contains("private"));
    }
    #[test]
    fn merges_due_earlier_today_and_deduplicates_calendar_groups() {
        let value = snapshot(
            &json!({"today":[{"id":"a"}],"overdue":[{"id":"a"},{"id":"b"}],"now":[{"id":"event","provider":"google"}],"allDay":[{"id":"event"}],"tasks":[],"timeZone":"UTC","generatedAt":"2026-09-08T00:00:00Z"}),
            "user",
            "https://api.test",
            None,
            &[],
            &HashMap::new(),
            None,
        );
        assert_eq!(value["reminders"].as_array().unwrap().len(), 2);
        assert_eq!(value["events"].as_array().unwrap().len(), 1);
        assert_eq!(value["events"][0]["provider"], "google");
        assert!(value.get("sessionToken").is_none());
    }
    #[tokio::test]
    async fn schedules_tomorrows_reminders_before_midnight_and_follows_pagination() {
        let cursor = "cursor+/=&";
        let mut pages = std::collections::VecDeque::from([
            json!({"items":[{"id":"today","dueAt":"2026-09-08T23:30:00Z"}],"nextCursor":cursor}),
            json!({"items":[{"id":"tomorrow","dueAt":"2026-09-09T12:00:00Z"}],"nextCursor":null}),
        ]);
        let mut requested = Vec::new();
        let upcoming = upcoming_reminders("2026-09-08T23:00:00Z", |path| {
            requested.push(path);
            std::future::ready(Ok(pages.pop_front().unwrap()))
        })
        .await
        .unwrap();
        assert_eq!(requested.len(), 2);
        for path in &requested {
            let url = url::Url::parse(&format!("https://api.test{path}")).unwrap();
            assert_eq!(url.path(), "/v1/reminders");
            let query: HashMap<_, _> = url.query_pairs().into_owned().collect();
            assert_eq!(query["completed"], "false");
            assert_eq!(query["limit"], "100");
            assert_eq!(query["dueAfter"], "2026-09-08T23:00:00+00:00");
            assert_eq!(query["dueBefore"], "2026-09-15T23:00:00+00:00");
        }
        assert!(requested[1].contains("cursor=cursor%2B%2F%3D%26"));
        let value = snapshot(
            &json!({"today":[{"id":"today","dueAt":"2026-09-08T23:00:00Z"}],"overdue":[{"id":"older"}],"timeZone":"America/New_York","generatedAt":"2026-09-08T23:00:00Z"}),
            "user",
            "https://api.test",
            None,
            &upcoming,
            &HashMap::new(),
            None,
        );
        let reminders = value["reminders"].as_array().unwrap();
        assert_eq!(reminders.len(), 3);
        assert_eq!(reminders[0]["dueAt"], "2026-09-08T23:30:00Z");
        assert!(reminders.iter().any(|item| item["id"] == "tomorrow"));
    }
    #[tokio::test]
    async fn refuses_partial_or_nonprogressing_reminder_pages() {
        let malformed = upcoming_reminders("2026-09-08T23:00:00Z", |_| {
            std::future::ready(Ok(json!({"items":[],"nextCursor":42})))
        })
        .await;
        assert!(malformed.is_err());
        let mut count = 0;
        let repeated = upcoming_reminders("2026-09-08T23:00:00Z", |_| {
            count += 1;
            std::future::ready(Ok(json!({"items":[],"nextCursor":"same"})))
        })
        .await;
        assert!(repeated.is_err());
        assert_eq!(count, 2);
        let failed = upcoming_reminders("2026-09-08T23:00:00Z", |_| {
            std::future::ready(Err("offline".into()))
        })
        .await;
        assert_eq!(failed.unwrap_err(), "offline");
        let invalid_time = upcoming_reminders("invalid", |_| {
            panic!("Invalid dates must not start a request");
            #[allow(unreachable_code)]
            std::future::ready(Ok(Value::Null))
        })
        .await;
        assert!(invalid_time.is_err());
    }
    #[test]
    fn calendar_now_keeps_the_apis_answer_and_drops_everything_else() {
        let occurrence = |id: &str, title: &str, starts: &str, ends: &str| json!({"event":{"id":id,"title":title,"attendees":[{"email":"a@example.com"}],"description":"secret"},"startsAt":starts,"endsAt":ends,"repeating":false});
        let response = json!({"today":{
            "generatedAt":"2026-12-07T15:00:00Z","timeZone":"America/New_York","date":"2026-12-07",
            "next":{"occurrence":occurrence("standup","Busy","2026-12-07T15:30:00Z","2026-12-07T16:00:00Z"),"startsInMinutes":30,"joinUrl":"https://meet.example.com/x"},
            "happeningNow":[occurrence("focus","Focus","2026-12-07T14:30:00Z","2026-12-07T15:15:00Z")],
            "later":[occurrence("review","Review","2026-12-07T19:00:00Z","2026-12-07T20:00:00Z")],
            "allDay":[],"nothingLeft":false,
            "ahead":{"from":"2026-12-08","through":"2026-12-12","items":[],"tasksIncluded":true},
            "freeTime":{"coverage":{"complete":true,"reasons":[]},"window":{"startsAt":"2026-12-07T15:00:00Z","endsAt":"2026-12-07T22:00:00Z"},"blocks":[{"startsAt":"2026-12-07T16:00:00Z","endsAt":"2026-12-07T19:00:00Z","minutes":180}],"totalMinutes":180,"minimumBlockMinutes":15,"countedCalendarIds":[],"othersCalendars":[],"unexpandedRepeatingEvents":0},
            "checks":{"meals":[{"meal":"lunch","window":{"startsAt":"2026-12-07T16:30:00Z","endsAt":"2026-12-07T19:00:00Z"},"hasRoom":false}],"overload":null,"mustDos":{"included":true,"tasks":[],"estimatedMinutes":0,"unestimated":0,"freeMinutes":180}}
        }});
        let value = calendar_now(&response).unwrap();
        assert_eq!(value["next"]["title"], "Busy");
        assert_eq!(value["next"]["joinUrl"], "https://meet.example.com/x");
        assert_eq!(value["next"]["id"], "standup|2026-12-07T15:30:00Z");
        assert_eq!(value["happeningNow"][0]["title"], "Focus");
        assert_eq!(value["later"][0]["endsAt"], "2026-12-07T20:00:00Z");
        assert_eq!(value["later"][0]["countsAsNext"], true);
        assert_eq!(value["coverage"], json!({"complete":true,"reasons":[]}));
        assert_eq!(value["freeBlocks"][0]["minutes"], 180);
        let mut uncertain = response.clone();
        let event = &mut uncertain["today"]["next"]["occurrence"]["event"];
        event["title"] = json!("Private booking");
        event["blockSourceEventId"] = json!("secret");
        uncertain["today"]["checks"]["overload"] =
            response["today"]["freeTime"]["blocks"][0].clone();
        uncertain["today"]["freeTime"]
            .as_object_mut()
            .unwrap()
            .remove("coverage");
        let legacy = calendar_now(&uncertain).unwrap();
        assert!(legacy["coverage"].is_null());
        uncertain["today"]["freeTime"]["coverage"] =
            json!({"complete":false, "reasons":["stale"], "calendarId":"secret"});
        let stale = calendar_now(&uncertain).unwrap();
        assert_eq!(
            stale["coverage"],
            json!({"complete":false,"reasons":["stale"]})
        );
        for answer in [legacy, stale] {
            assert_eq!(answer["freeBlocks"], json!([]));
            assert_eq!(answer["meals"], json!([]));
            assert!(answer["overload"].is_null());
            assert_eq!(answer["next"]["title"], "Busy");
            assert!(answer["next"]["joinUrl"].is_null());
            assert!(!answer.to_string().contains("secret"));
        }
        assert_eq!(
            value["meals"][0],
            json!({"meal":"lunch","endsAt":"2026-12-07T19:00:00Z","hasRoom":false})
        );
        assert!(value["overload"].is_null());
        let text = value.to_string();
        assert!(!text.contains("secret") && !text.contains("a@example.com"));
        let mut private = response.clone();
        let event = &mut private["today"]["next"]["occurrence"]["event"];
        event["visibility"] = json!("private");
        event["title"] = json!("Private visit");
        private["today"]["later"][0]["event"]["visibility"] = json!("private");
        let redacted = calendar_now(&private).unwrap();
        assert_eq!(redacted["next"]["title"], "Busy");
        assert!(redacted["next"]["joinUrl"].is_null());
        assert_eq!(redacted["later"][0]["title"], "Busy");
        assert!(!redacted.to_string().contains("Private visit"));
        let mut quiet = response.clone();
        quiet["today"]["next"] = Value::Null;
        quiet["today"]["happeningNow"] = json!([]);
        quiet["today"]["later"] = json!([]);
        quiet["today"]["nothingLeft"] = json!(true);
        let quiet = calendar_now(&quiet).unwrap();
        assert!(quiet["next"].is_null());
        assert_eq!(quiet["nothingLeft"], true);
        assert!(calendar_now(&json!({"today":{"timeZone":"UTC"}})).is_none());
        assert!(calendar_now(&json!({})).is_none());
        let published = snapshot(
            &json!({"timeZone":"UTC","generatedAt":"2026-12-07T15:00:00Z"}),
            "user",
            "https://api.test",
            None,
            &[],
            &HashMap::new(),
            Some(value),
        );
        assert_eq!(published["calendarToday"]["date"], "2026-12-07");
    }
    #[test]
    fn declines_require_the_events_calendar_account_identity() {
        let emails = calendar_account_emails(
            &json!({"calendars":[{"id":"work","accountId":"work-account"},{"id":"personal","accountId":"personal-account"},{"id":"unknown","accountId":"missing"}]}),
            &json!({"accounts":[{"id":"work-account","email":"Work@Example.com"},{"id":"personal-account","email":"personal@example.com"}]}),
        );
        let declined = json!({"id":"declined","calendarId":"work","status":"confirmed","attendees":[{"email":"work@example.com","response":"declined"}]});
        let other_declined = json!({"id":"other","calendarId":"personal","status":"confirmed","attendees":[{"email":"work@example.com","response":"declined"},{"email":"personal@example.com","response":"accepted"}]});
        let unknown = json!({"id":"unknown","calendarId":"unknown","status":"confirmed","attendees":[{"email":"work@example.com","response":"declined"}]});
        assert!(declined_by_calendar_account(&declined, &emails));
        assert!(!declined_by_calendar_account(&other_declined, &emails));
        assert!(!declined_by_calendar_account(&unknown, &emails));
        assert!(!declined_by_calendar_account(
            &json!({"calendarId":"work"}),
            &emails
        ));
        let value = snapshot(
            &json!({"now":[declined,other_declined,unknown],"timeZone":"UTC","generatedAt":"2026-09-08T23:00:00Z"}),
            "user",
            "https://api.test",
            None,
            &[],
            &emails,
            None,
        );
        let events = value["events"].as_array().unwrap();
        assert_eq!(events.len(), 2);
        assert!(events.iter().all(|event| event["status"] == "confirmed"));
        assert!(events.iter().all(|event| event.get("attendees").is_none()));
    }
}

async fn poll_mail(
    app: &tauri::AppHandle,
    server: &str,
    user: &str,
    generation: u64,
) -> Result<(), String> {
    let state = app.state::<DesktopState>();
    let directory = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    use std::hash::{Hash, Hasher};
    let mut identity_hash = std::collections::hash_map::DefaultHasher::new();
    (server, user).hash(&mut identity_hash);
    let path = directory.join(format!("mail-cursor-{:016x}.json", identity_hash.finish()));
    let stored = std::fs::read(&path)
        .ok()
        .and_then(|data| serde_json::from_slice::<Value>(&data).ok());
    let cursor = stored
        .as_ref()
        .filter(|s| s["serverUrl"] == server && s["userId"] == user)
        .and_then(|s| s["cursor"].as_str())
        .filter(|c| c.bytes().all(|b| b.is_ascii_digit()));
    let endpoint = cursor
        .map(|c| format!("/v1/desktop/activity?cursor={c}"))
        .unwrap_or("/v1/desktop/activity".into());
    let page = get(app, server, &endpoint).await?;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err("Account changed".into());
    }
    let mut catchup_accounts = std::collections::HashSet::new();
    for event in page["events"].as_array().into_iter().flatten() {
        let age = event["receivedAt"]
            .as_str()
            .and_then(|d| chrono::DateTime::parse_from_rfc3339(d).ok())
            .map(|d| chrono::Utc::now().signed_duration_since(d).num_seconds());
        if age.is_some_and(|seconds| seconds >= 900) {
            if let Some(account) = event["accountId"].as_str() {
                catchup_accounts.insert(account.to_string());
            }
            continue;
        }
        if !age.is_some_and(|seconds| (0..900).contains(&seconds)) {
            continue;
        }
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("Account changed".into());
        }
        let _publication = state.settings.lock().await;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("Account changed".into());
        }
        crate::native::call(app,json!({"op":"mail","id":event["id"],"accountId":event["accountId"],"userId":user,"serverUrl":server,"title":event["subject"],"body":event["sender"],"path":format!("/mail?thread={}",event["threadId"].as_str().unwrap_or(""))})).await?;
    }
    // One private catch-up per mailbox/day, even when the replay spans many feed pages.
    for account in catchup_accounts {
        let _transition = state.settings.lock().await;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("Account changed".into());
        }
        crate::native::call(app,json!({"op":"mail","id":format!("catchup:{account}:{}",chrono::Local::now().format("%Y-%m-%d")),"accountId":account,"userId":user,"serverUrl":server,"title":"Mail arrived while you were away","path":"/mail"})).await?;
    }
    let next = page["cursor"]
        .as_str()
        .filter(|c| !c.is_empty() && c.bytes().all(|b| b.is_ascii_digit()))
        .ok_or("Invalid mail feed cursor")?;
    let _lock = state.settings.lock().await;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err("Account changed".into());
    }
    let temporary = path.with_extension("tmp");
    std::fs::write(
        &temporary,
        json!({"serverUrl":server,"userId":user,"cursor":next}).to_string(),
    )
    .map_err(|e| e.to_string())?;
    std::fs::rename(temporary, path).map_err(|e| e.to_string())?;
    if page["hasMore"] == true {
        state.refresh.notify_one();
    }
    Ok(())
}
