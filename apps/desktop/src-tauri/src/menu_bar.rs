//! The next event in the menu bar (NOH-187): a short title beside the tray icon and today's
//! remaining events at the top of the tray menu. It reads the calendar today answer the
//! coordinator saves for widgets (redacted, so private events are "Busy") and only picks what is
//! current; next, free time and the checks stay the API's.
//!
//! A due ritual adds one dot beside the icon and its row at the top of the menu (rituals spec,
//! "How it looks on each device > Mac"); nothing floats unless the person turned that on.
use crate::desktop::DesktopState;
use chrono::{DateTime, TimeZone, Utc};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::Manager;

/// Today's remaining events listed after the next one.
const LATER_LIMIT: usize = 4;
/// Characters of an event title shown beside the icon.
const TITLE_LIMIT: usize = 20;
/// The title names the next event only when it starts within this many minutes (agreed with the
/// Today menu bar work, #513); a running event is named instead when nothing starts that soon.
const TITLE_WINDOW_MINUTES: i64 = 60;
/// Data older than this is marked as possibly outdated, as the widgets do.
const STALE_AFTER_MINUTES: i64 = 15;

#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    /// The occurrence id the desktop snapshot gives (event id and start), so two private
    /// "Busy" events at the same time stay two rows.
    pub id: String,
    pub title: String,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub join_url: Option<String>,
    /// The API's mark for an event that can be the next commitment; absent means yes.
    pub counts_as_next: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Row {
    /// The ritual that is due now, by its title ("Morning check-in").
    Ritual(String),
    /// An event in progress.
    Now(Event),
    Next(Event),
    Join(Event),
    Later(Event),
    Outdated,
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Model {
    /// Beside the icon, e.g. "dentist · 40m" or "standup · now"; none when nothing starts within
    /// the hour and nothing is running.
    pub title: Option<String>,
    pub rows: Vec<Row>,
}

#[derive(Clone)]
struct Saved {
    server_url: String,
    account_id: String,
    calendar_today: Value,
    stale: bool,
}
static SAVED: Mutex<Option<Saved>> = Mutex::new(None);
/// The title of the ritual due now for the signed-in account, kept by the ritual loop.
static DUE_RITUAL: Mutex<Option<String>> = Mutex::new(None);
/// The dot beside the icon while a ritual is due.
const RITUAL_DOT: &str = "•";
/// The link, server and account behind the menu's "join" item.
type JoinTarget = (String, String, String);
/// The last model and join target shown, so an unchanged minute does not rebuild an open menu.
static SHOWN: Mutex<Option<(Model, Option<JoinTarget>)>> = Mutex::new(None);
/// The join target of the menu now on screen, written together with that menu so a click never
/// pairs one account's link with another account.
static JOIN_TARGET: Mutex<Option<JoinTarget>> = Mutex::new(None);

/// A poisoned lock only means another refresh panicked; the value is still usable.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The menu's join link with the server and account its menu was built for, so the action is
/// checked against the account that is signed in when it is clicked.
pub fn join_target() -> Option<JoinTarget> {
    lock(&JOIN_TARGET).clone()
}

fn time(raw: &Value) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(raw.as_str()?)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}

fn event(value: &Value) -> Option<Event> {
    Some(Event {
        id: value["id"].as_str().unwrap_or_default().to_string(),
        title: value["title"].as_str()?.to_string(),
        starts_at: time(&value["startsAt"])?,
        ends_at: time(&value["endsAt"])?,
        join_url: value["joinUrl"]
            .as_str()
            .filter(|url| safe_join_url(url))
            .map(str::to_string),
        counts_as_next: value["countsAsNext"].as_bool().unwrap_or(true),
    })
}

fn safe_join_url(raw: &str) -> bool {
    url::Url::parse(raw).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

/// "40m", "1h 5m", "2h". Rounds up so an event never reads as starting sooner than it does.
pub fn countdown(now: DateTime<Utc>, start: DateTime<Utc>) -> String {
    let seconds = (start - now).num_seconds().max(0);
    let minutes = ((seconds + 59) / 60).max(1);
    match (minutes / 60, minutes % 60) {
        (0, m) => format!("{m}m"),
        (h, 0) => format!("{h}h"),
        (h, m) => format!("{h}h {m}m"),
    }
}

fn short(title: &str) -> String {
    let title = title.trim();
    if title.chars().count() <= TITLE_LIMIT {
        return title.to_string();
    }
    let cut: String = title.chars().take(TITLE_LIMIT - 1).collect();
    // End on a whole word when the cut lands inside one.
    let cut = match (title.chars().nth(TITLE_LIMIT - 1), cut.rfind(' ')) {
        (Some(c), Some(space)) if !c.is_whitespace() => cut[..space].to_string(),
        _ => cut,
    };
    format!("{}…", cut.trim_end())
}

/// What the menu bar shows at `now` for the saved calendar today answer.
pub fn model(calendar_today: &Value, now: DateTime<Utc>, stale: bool) -> Model {
    let mut events: Vec<Event> = Vec::new();
    let next = &calendar_today["next"];
    let candidates = calendar_today["happeningNow"]
        .as_array()
        .into_iter()
        .flatten()
        .chain((!next.is_null()).then_some(next))
        .chain(calendar_today["later"].as_array().into_iter().flatten());
    for value in candidates {
        if let Some(e) = event(value) {
            let same = |x: &Event| {
                if e.id.is_empty() || x.id.is_empty() {
                    x.title == e.title && x.starts_at == e.starts_at
                } else {
                    x.id == e.id
                }
            };
            if !events.iter().any(same) {
                events.push(e);
            }
        }
    }
    events.sort_by_key(|e| e.starts_at);
    let running: Vec<&Event> = events
        .iter()
        .filter(|e| e.starts_at <= now && e.ends_at > now)
        .collect();
    // The title, the "now" row and the join item name only the person's own busy events; someone
    // else's running event stays a listed row.
    let current: Vec<&Event> = running
        .iter()
        .copied()
        .filter(|e| e.counts_as_next)
        .collect();
    // Someone else's, free or cancelled events are listed but never become next.
    let first = events
        .iter()
        .find(|e| e.starts_at > now && e.counts_as_next);
    let upcoming = events
        .iter()
        .filter(|e| e.starts_at > now && Some(*e) != first);
    let mut rows = Vec::new();
    if let Some(e) = current.last() {
        rows.push(Row::Now((*e).clone()));
    }
    let others_running = running
        .iter()
        .filter(|e| !e.counts_as_next)
        .map(|e| Row::Later((*e).clone()));
    if let Some(e) = first {
        rows.push(Row::Next(e.clone()));
    }
    // A call that has just started is the one to join; otherwise the next one.
    let join = current
        .iter()
        .rev()
        .copied()
        .chain(first)
        .find(|e| e.join_url.is_some());
    if let Some(e) = join {
        rows.push(Row::Join(e.clone()));
    }
    rows.extend(
        others_running
            .chain(upcoming.cloned().map(Row::Later))
            .take(LATER_LIMIT),
    );
    if stale && !rows.is_empty() {
        rows.push(Row::Outdated);
    }
    Model {
        title: first
            .filter(|e| (e.starts_at - now).num_seconds() <= TITLE_WINDOW_MINUTES * 60)
            .map(|e| format!("{} · {}", short(&e.title), countdown(now, e.starts_at)))
            .or_else(|| current.last().map(|e| format!("{} · now", short(&e.title)))),
        rows,
    }
}

/// Adds the due ritual to a model: a dot before the title and its row first in the menu.
pub fn with_ritual(mut model: Model, ritual: Option<&str>) -> Model {
    let Some(title) = ritual.map(str::trim).filter(|t| !t.is_empty()) else {
        return model;
    };
    model.title = Some(match model.title {
        Some(title) => format!("{RITUAL_DOT} {title}"),
        None => RITUAL_DOT.to_string(),
    });
    model.rows.insert(0, Row::Ritual(title.to_string()));
    model
}

/// Records the ritual due now (or none). Returns whether it changed, so the caller refreshes.
pub fn set_due_ritual(title: Option<String>) -> bool {
    let mut due = lock(&DUE_RITUAL);
    if *due == title {
        return false;
    }
    *due = title;
    true
}

pub fn menu_id_is_ritual(id: &str) -> bool {
    id == "ritual-due"
}

/// The menu text for a row, with times in `zone`.
pub fn label<Z: TimeZone>(row: &Row, zone: &Z) -> String
where
    Z::Offset: std::fmt::Display,
{
    let at = |d: &DateTime<Utc>| d.with_timezone(zone).format("%-I:%M %p").to_string();
    match row {
        Row::Now(e) => format!("now · {} · until {}", e.title, at(&e.ends_at)),
        Row::Next(e) | Row::Later(e) => format!("{} · {}", at(&e.starts_at), e.title),
        Row::Join(e) => format!("join {}", e.title),
        Row::Ritual(title) => title.clone(),
        Row::Outdated => "may be outdated".into(),
    }
}

/// Saves the answer the coordinator just published for this account, or forgets it.
pub fn save(server_url: &str, account_id: &str, calendar_today: Option<&Value>, stale: bool) {
    *lock(&SAVED) = calendar_today.map(|value| Saved {
        server_url: server_url.into(),
        account_id: account_id.into(),
        calendar_today: value.clone(),
        stale,
    });
}

pub fn menu_id_is_calendar(id: &str) -> bool {
    id.starts_with(crate::today_menu::CALENDAR_ID_PREFIX)
}

/// Rebuilds the title and menu when what they show has changed.
pub async fn refresh(app: &tauri::AppHandle) {
    let state = app.state::<DesktopState>();
    let server = state.settings.lock().await.server_url.clone();
    let account = state.account_id.lock().await.clone();
    let saved = lock(&SAVED).clone();
    let now = Utc::now();
    let (model, owner) = match (saved, account) {
        (Some(s), Some(account)) if s.server_url == server && s.account_id == account => {
            let old = time(&s.calendar_today["generatedAt"])
                .is_none_or(|at| (now - at).num_minutes() >= STALE_AFTER_MINUTES);
            (
                model(&s.calendar_today, now, s.stale || old),
                Some((server, account)),
            )
        }
        // No calendar answer for this account: only a due ritual, if any.
        (_, Some(account)) => (Model::default(), Some((server, account))),
        // Signed out: nothing beside the icon.
        (_, None) => (Model::default(), None),
    };
    let ritual = owner.as_ref().and(lock(&DUE_RITUAL).clone());
    let model = with_ritual(model, ritual.as_deref());
    let join = model.rows.iter().find_map(|row| match row {
        Row::Join(e) => e.join_url.clone(),
        _ => None,
    });
    let signed_out = owner.is_none();
    let target = owner
        .zip(join)
        .map(|((server, account), url)| (url, server, account));
    let shown_now = (model.clone(), target.clone());
    {
        let mut shown = lock(&SHOWN);
        if shown.as_ref() == Some(&shown_now) {
            return;
        }
        *shown = Some(shown_now);
    }
    if crate::lifecycle::update_calendar_menu(app, model, signed_out) {
        *lock(&JOIN_TARGET) = target;
    } else {
        *lock(&JOIN_TARGET) = None;
        *lock(&SHOWN) = None;
    }
}

/// Forgets the saved answer and clears the title and menu now, on sign-out or a server switch.
pub fn forget(app: &tauri::AppHandle) {
    save("", "", None, false);
    set_due_ritual(None);
    let app = app.clone();
    tauri::async_runtime::spawn(async move { refresh(&app).await });
}

/// Keeps the countdown current: one refresh just after each minute turns.
pub async fn run(app: tauri::AppHandle) {
    loop {
        refresh(&app).await;
        let into_minute = Utc::now().timestamp() % 60;
        tokio::time::sleep(std::time::Duration::from_secs((61 - into_minute) as u64)).await;
    }
}

/// The join action for a row, checked again by `lifecycle::action` against the signed-in account.
pub fn join_action(url: &str, server_url: &str, account_id: Option<&str>) -> Value {
    json!({"action":"join","url":url,"serverUrl":server_url,"accountId":account_id})
}

#[cfg(test)]
mod tests {
    use super::*;
    fn at(hm: &str) -> DateTime<Utc> {
        time(&json!(format!("2026-12-07T{hm}:00Z"))).unwrap()
    }
    fn occurrence(title: &str, start: &str, end: &str) -> Value {
        json!({"id":title,"title":title,"startsAt":format!("2026-12-07T{start}:00Z"),"endsAt":format!("2026-12-07T{end}:00Z")})
    }
    fn today() -> Value {
        let mut next = occurrence("standup", "15:30", "16:00");
        next["joinUrl"] = json!("https://meet.example.com/x");
        json!({
            "generatedAt":"2026-12-07T15:00:00Z","next":next,
            "happeningNow":[occurrence("focus","14:30","15:15")],
            "later":[occurrence("dentist","17:00","18:00"),occurrence("Busy","19:00","19:30"),
                     occurrence("a","20:00","20:15"),occurrence("b","20:30","20:45"),
                     occurrence("c","21:00","21:15"),occurrence("d","21:30","21:45")],
        })
    }

    #[test]
    fn one_tray_preserves_the_ritual_join_and_today_fallback() {
        use crate::today_menu::{compose_tray, entry_id, entry_text};
        let briefing = json!({"serverUrl":"https://one.test","accountId":"a","title":"2","top":[{"kind":"text","text":"Verdict"}],
            "nextEvent":{"kind":"link","text":"Fallback","path":"/calendar"}});
        let calendar = model(&today(), at("15:00"), false);
        let (title, entries) = compose_tray(&briefing, &with_ritual(calendar, Some("Morning")));
        assert_eq!(title, "• 2 · standup · 30m");
        assert_eq!(entry_id(0, &entries[0]).as_deref(), Some("ritual-due"));
        assert_eq!(entry_text(&entries[1]), "Verdict");
        assert!(entries
            .iter()
            .enumerate()
            .any(|(i, e)| entry_id(i, e).as_deref() == Some("calendar:join")));
        assert!(!entries.iter().any(|e| entry_text(e) == "Fallback"));
        let ritual = with_ritual(Model::default(), Some("Morning"));
        let (title, entries) = compose_tray(&briefing, &ritual);
        assert_eq!(title, "• 2");
        assert!(entries.iter().any(|e| entry_text(e) == "Fallback"));
    }

    #[test]
    fn countdown_is_short_and_rounds_up() {
        assert_eq!(countdown(at("15:00"), at("15:40")), "40m");
        assert_eq!(
            countdown(at("15:00"), at("15:40") - chrono::Duration::seconds(30)),
            "40m"
        );
        assert_eq!(countdown(at("15:00"), at("16:05")), "1h 5m");
        assert_eq!(countdown(at("15:00"), at("17:00")), "2h");
        assert_eq!(
            countdown(at("15:00"), at("15:00") + chrono::Duration::seconds(5)),
            "1m"
        );
    }

    #[test]
    fn title_and_menu_follow_the_apis_answer() {
        let m = model(&today(), at("15:00"), false);
        assert_eq!(m.title.as_deref(), Some("standup · 30m"));
        let labels: Vec<_> = m.rows.iter().map(|r| label(r, &Utc)).collect();
        assert_eq!(
            labels,
            [
                "now · focus · until 3:15 PM",
                "3:30 PM · standup",
                "join standup",
                "5:00 PM · dentist",
                "7:00 PM · Busy",
                "8:00 PM · a",
                "8:30 PM · b",
            ]
        );
    }

    #[test]
    fn moves_on_without_new_data_and_keeps_join_while_the_call_runs() {
        let m = model(&today(), at("15:35"), false);
        // The dentist is more than an hour away, so the running call is named.
        assert_eq!(m.title.as_deref(), Some("standup · now"));
        assert!(matches!(&m.rows[0], Row::Now(e) if e.title == "standup"));
        assert!(matches!(&m.rows[2], Row::Join(e) if e.title == "standup"));
    }

    #[test]
    fn the_title_waits_until_the_next_event_is_within_the_hour() {
        let quiet =
            json!({"next":occurrence("dentist","17:00","18:00"),"happeningNow":[],"later":[]});
        let m = model(&quiet, at("15:59"), false);
        assert_eq!(m.title, None);
        assert!(matches!(&m.rows[0], Row::Next(e) if e.title == "dentist"));
        let m = model(&today(), at("16:00"), false);
        assert_eq!(m.title.as_deref(), Some("dentist · 1h"));
        let m = model(&today(), at("16:30"), false);
        assert_eq!(m.title.as_deref(), Some("dentist · 30m"));
    }

    #[test]
    fn someone_elses_event_is_listed_but_never_next() {
        let mut value = today();
        let mut theirs = occurrence("their 1:1", "15:10", "15:20");
        theirs["countsAsNext"] = json!(false);
        value["later"] = json!([theirs]);
        let m = model(&value, at("15:00"), false);
        assert_eq!(m.title.as_deref(), Some("standup · 30m"));
        assert!(m
            .rows
            .iter()
            .any(|r| matches!(r, Row::Later(e) if e.title == "their 1:1")));
    }

    #[test]
    fn someone_elses_running_event_is_listed_but_not_named_now() {
        let mut value = today();
        let mut gym = occurrence("Gym", "14:30", "16:00");
        gym["countsAsNext"] = json!(false);
        gym["joinUrl"] = json!("https://meet.example.com/gym");
        value["happeningNow"] = json!([gym]);
        value["next"] = json!(null);
        value["later"] = json!([occurrence("dentist", "17:00", "18:00")]);
        let m = model(&value, at("15:00"), false);
        assert_eq!(m.title, None);
        assert!(!m
            .rows
            .iter()
            .any(|r| matches!(r, Row::Now(_) | Row::Join(_))));
        assert!(m
            .rows
            .iter()
            .any(|r| matches!(r, Row::Later(e) if e.title == "Gym")));
    }

    #[test]
    fn two_private_events_at_once_stay_two_rows() {
        let mut value = today();
        let mut a = occurrence("Busy", "17:00", "18:00");
        a["id"] = json!("a|2026-12-07T17:00:00Z");
        let mut b = occurrence("Busy", "17:00", "18:00");
        b["id"] = json!("b|2026-12-07T17:00:00Z");
        value["later"] = json!([a, b]);
        let m = model(&value, at("16:30"), false);
        let busy = m
            .rows
            .iter()
            .filter(|r| matches!(r, Row::Next(e) | Row::Later(e) if e.title == "Busy"))
            .count();
        assert_eq!(busy, 2);
    }

    #[test]
    fn nothing_beside_the_icon_when_the_day_is_done() {
        let m = model(&today(), at("22:00"), false);
        assert_eq!(m, Model::default());
        let empty = json!({"next":null,"happeningNow":[],"later":[]});
        assert_eq!(model(&empty, at("15:00"), true), Model::default());
    }

    #[test]
    fn long_titles_are_cut_and_unsafe_links_dropped() {
        let mut value = today();
        value["next"]["title"] = json!("quarterly planning with the whole team");
        value["next"]["joinUrl"] = json!("http://meet.example.com/x");
        let m = model(&value, at("15:20"), true);
        assert_eq!(m.title.as_deref(), Some("quarterly planning… · 10m"));
        assert!(!m.rows.iter().any(|r| matches!(r, Row::Join(_))));
        assert_eq!(m.rows.last(), Some(&Row::Outdated));
    }

    #[test]
    fn a_due_ritual_adds_a_dot_and_its_row_first() {
        let m = with_ritual(
            model(&today(), at("15:00"), false),
            Some("Morning check-in"),
        );
        assert_eq!(m.title.as_deref(), Some("• standup · 30m"));
        assert_eq!(m.rows[0], Row::Ritual("Morning check-in".into()));
        assert_eq!(label(&m.rows[0], &Utc), "Morning check-in");
        assert!(matches!(&m.rows[1], Row::Now(e) if e.title == "focus"));

        let quiet = with_ritual(Model::default(), Some("Evening wind-down"));
        assert_eq!(quiet.title.as_deref(), Some("•"));
        assert_eq!(quiet.rows, [Row::Ritual("Evening wind-down".into())]);

        assert_eq!(with_ritual(Model::default(), None), Model::default());
        assert_eq!(with_ritual(Model::default(), Some("  ")), Model::default());
        assert!(menu_id_is_ritual("ritual-due"));
        assert!(!menu_id_is_ritual("ritual"));
    }

    #[test]
    fn the_due_ritual_is_set_once_until_it_changes() {
        set_due_ritual(None);
        assert!(set_due_ritual(Some("Payday".into())));
        assert!(!set_due_ritual(Some("Payday".into())));
        assert!(set_due_ritual(None));
        assert!(!set_due_ritual(None));
    }

    #[test]
    fn saved_answers_belong_to_one_account() {
        save("https://api.test", "user", Some(&today()), false);
        assert_eq!(
            lock(&SAVED).as_ref().map(|s| s.account_id.clone()),
            Some("user".into())
        );
        save("https://api.test", "user", None, false);
        assert!(lock(&SAVED).is_none());
        assert!(menu_id_is_calendar("calendar:join"));
        assert!(!menu_id_is_calendar("open"));
        assert_eq!(
            join_action(
                "https://meet.example.com/x",
                "https://api.test",
                Some("user")
            )["action"],
            "join"
        );
    }
}
