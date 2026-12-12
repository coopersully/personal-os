//! The menu bar item's title and dropdown. Today owns the composition: the Swift companion words
//! the briefing (`TodayMenuModel`: `title`, `tooltip`, `top`, `nextEvent`, `bottom`), and a
//! Calendar section can be slotted in through the seam below. Everything here is pure and tested;
//! `lifecycle.rs` only renders the result into the tray.

use crate::lifecycle::safe_route;
use serde_json::Value;

pub const TRAY_ID: &str = "nohmi";
const LINK_PREFIX: &str = "today-open:";
/// Joins the needs-you count and the Calendar fragment in the title.
const TITLE_JOIN: &str = " · ";
pub const STALE_MARK: &str = "\u{2013}";
pub const CALENDAR_ID_PREFIX: &str = "calendar:";

/// A row supplied by another workspace's menu model (Calendar). It keeps its own id, and its
/// owner handles the click.
#[derive(Debug, Clone, PartialEq)]
pub struct ForeignRow {
    pub id: String,
    pub text: String,
    pub enabled: bool,
}

/// One line of the dropdown, before the fixed app items.
#[derive(Debug, Clone, PartialEq)]
pub enum MenuEntry {
    Text(String),
    /// Opens an app route through the `today-open:` id.
    Link(String, String),
    Foreign(ForeignRow),
    Separator,
}

fn clip(text: &str, limit: usize) -> String {
    let line = text.replace(['\r', '\n'], " ");
    if line.chars().count() <= limit {
        return line;
    }
    line.chars().take(limit - 1).chain(['…']).collect()
}

/// Validates one section of the companion's model: links must be safe app routes and text is one
/// bounded line.
fn section(items: &Value) -> Vec<MenuEntry> {
    let mut entries = Vec::new();
    for item in items.as_array().into_iter().flatten().take(32) {
        let text = clip(item["text"].as_str().unwrap_or(""), 96);
        entries.push(match item["kind"].as_str() {
            Some("separator") => MenuEntry::Separator,
            Some("link") => match item["path"].as_str().filter(|path| safe_route(path)) {
                Some(path) if !text.is_empty() => MenuEntry::Link(text, path.to_string()),
                _ if !text.is_empty() => MenuEntry::Text(text),
                _ => continue,
            },
            Some("text") if !text.is_empty() => MenuEntry::Text(text),
            _ => continue,
        });
    }
    entries
}

/// Separators never lead, trail or repeat.
fn tidy(entries: Vec<MenuEntry>) -> Vec<MenuEntry> {
    let mut result: Vec<MenuEntry> = Vec::new();
    for entry in entries {
        if entry == MenuEntry::Separator
            && matches!(result.last(), None | Some(MenuEntry::Separator))
        {
            continue;
        }
        result.push(entry);
    }
    if result.last() == Some(&MenuEntry::Separator) {
        result.pop();
    }
    result
}

/// The dropdown above the fixed app items: verdict and needs-you rows, then the Calendar section,
/// then money, handled count, per-source last checks and Open Today. Today's own next-event row
/// appears only while the Calendar section is empty, so an event is never listed twice.
pub fn compose_menu(model: &Value, calendar_rows: &[ForeignRow]) -> Vec<MenuEntry> {
    // Calendar rows must carry Calendar's id prefix, so one can never fire an app action.
    let calendar: Vec<ForeignRow> = calendar_rows
        .iter()
        .filter(|row| row.id.starts_with(CALENDAR_ID_PREFIX) && !row.text.trim().is_empty())
        .take(16)
        .map(|row| ForeignRow {
            id: row.id.clone(),
            text: clip(&row.text, 96),
            enabled: row.enabled,
        })
        .collect();
    let mut entries = section(&model["top"]);
    entries.push(MenuEntry::Separator);
    if calendar.is_empty() {
        entries.extend(section(&Value::Array(
            model
                .get("nextEvent")
                .filter(|v| !v.is_null())
                .cloned()
                .into_iter()
                .collect(),
        )));
    } else {
        entries.extend(calendar.into_iter().map(MenuEntry::Foreign));
        entries.push(MenuEntry::Separator);
    }
    entries.extend(section(&model["bottom"]));
    tidy(entries)
}

/// Today's part of the title: the needs-you count (capped "99+"), the stale dash, or nothing when
/// clear, not set up or signed out.
pub fn count_title(model: &Value) -> Option<String> {
    let title = model["title"].as_str().unwrap_or("");
    let digits = !title.is_empty() && title.len() <= 2 && title.chars().all(|c| c.is_ascii_digit());
    (digits && title != "0" || title == "99+" || title == STALE_MARK).then(|| title.to_string())
}

/// The text beside the icon: "2 · dentist 40m", "2", "– · dentist 40m", "dentist 40m", or
/// empty for the bare mark.
pub fn compose_title(model: &Value, calendar_fragment: Option<&str>) -> String {
    let fragment = calendar_fragment
        .map(|f| clip(f.trim(), 40))
        .filter(|f| !f.is_empty());
    [count_title(model), fragment]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(TITLE_JOIN)
}

/// Keep the due ritual first without letting it suppress Today's fallback event.
pub fn compose_tray(today: &Value, calendar: &crate::menu_bar::Model) -> (String, Vec<MenuEntry>) {
    use crate::menu_bar::{label, Row};
    let mut ritual = None;
    let mut rows = Vec::new();
    for (index, row) in calendar.rows.iter().enumerate() {
        let id = match row {
            Row::Ritual(title) => {
                ritual = Some(title);
                continue;
            }
            Row::Join(_) => "calendar:join".to_string(),
            Row::Outdated => format!("calendar:outdated-{index}"),
            _ => format!("calendar:event-{index}"),
        };
        rows.push(ForeignRow {
            id,
            text: label(row, &chrono::Local),
            enabled: !matches!(row, Row::Outdated),
        });
    }
    let mut entries = compose_menu(today, &rows);
    let fragment = calendar.title.as_deref();
    if let Some(text) = ritual {
        entries.insert(
            0,
            MenuEntry::Foreign(ForeignRow {
                id: "ritual-due".into(),
                text: text.clone(),
                enabled: true,
            }),
        );
        let title = compose_title(
            today,
            fragment.map(|f| f.trim_start_matches('•').trim_start()),
        );
        return (format!("• {title}").trim_end().to_string(), entries);
    }
    (compose_title(today, fragment), entries)
}

/// The id for a Today link row; the index keeps ids unique when two rows open the same route.
pub fn link_id(index: usize, path: &str) -> String {
    format!("{LINK_PREFIX}{index}:{path}")
}

/// The app route a Today link id opens, or None for ids Today does not own or unsafe routes.
pub fn route_for_id(id: &str) -> Option<&str> {
    let (_, path) = id.strip_prefix(LINK_PREFIX)?.split_once(':')?;
    safe_route(path).then_some(path)
}

/// The menu item id an entry renders with, or None for a separator.
pub fn entry_id(index: usize, entry: &MenuEntry) -> Option<String> {
    match entry {
        MenuEntry::Text(_) => Some(format!("today-text:{index}")),
        MenuEntry::Link(_, path) => Some(link_id(index, path)),
        MenuEntry::Foreign(row) => Some(row.id.clone()),
        MenuEntry::Separator => None,
    }
}

fn enabled(entry: &MenuEntry) -> bool {
    match entry {
        MenuEntry::Link(..) => true,
        MenuEntry::Foreign(row) => row.enabled,
        MenuEntry::Text(_) | MenuEntry::Separator => false,
    }
}

pub fn entry_text(entry: &MenuEntry) -> &str {
    match entry {
        MenuEntry::Text(text) | MenuEntry::Link(text, _) => text,
        MenuEntry::Foreign(row) => &row.text,
        MenuEntry::Separator => "",
    }
}

/// True when two compositions have the same items (ids, kinds, enabled state) in the same order,
/// so the open menu can keep its items and only change their text.
pub fn same_structure(left: &[MenuEntry], right: &[MenuEntry]) -> bool {
    left.len() == right.len()
        && left.iter().zip(right).enumerate().all(|(index, (a, b))| {
            std::mem::discriminant(a) == std::mem::discriminant(b)
                && entry_id(index, a) == entry_id(index, b)
                && enabled(a) == enabled(b)
        })
}

/// Menu updates arrive as separate async tasks and can land out of order. Each carries the
/// companion's increasing sequence; anything not newer than the last applied update is dropped,
/// so a signed-in menu can never overwrite the cleared one that followed it.
#[derive(Debug, Default)]
pub struct MenuSequence(u64);
impl MenuSequence {
    pub fn accept(&mut self, sequence: Option<u64>) -> bool {
        match sequence {
            Some(next) if next > self.0 => {
                self.0 = next;
                true
            }
            _ => false,
        }
    }
}

pub fn tooltip(model: &Value) -> String {
    let tooltip = clip(model["tooltip"].as_str().unwrap_or(""), 96);
    if tooltip.is_empty() {
        "nohmi".into()
    } else {
        tooltip
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn model(title: &str) -> Value {
        json!({"title":title,"tooltip":"nohmi · 2 things need you",
            "top":[{"kind":"text","text":"2 things need you"},
                   {"kind":"link","text":"Pay rent · Overdue","path":"/tasks?task=t1"},
                   {"kind":"link","text":"Escape","path":"//evil.test"}],
            "nextEvent":{"kind":"link","text":"Next: Standup · 11:00 AM","path":"/calendar?event=e1"},
            "bottom":[{"kind":"link","text":"$420 left","path":"/finances"},
                      {"kind":"text","text":"Handled for you: 4"},
                      {"kind":"separator","text":""},
                      {"kind":"text","text":"Tasks · checked 9:55 AM"},
                      {"kind":"separator","text":""},
                      {"kind":"link","text":"Open Today","path":"/today"}]})
    }
    fn text(value: &str) -> MenuEntry {
        MenuEntry::Text(value.into())
    }
    fn link(value: &str, path: &str) -> MenuEntry {
        MenuEntry::Link(value.into(), path.into())
    }

    #[test]
    fn title_combines_count_and_calendar_fragment() {
        let fragment = Some("dentist 40m");
        assert_eq!(compose_title(&model("2"), fragment), "2 · dentist 40m");
        assert_eq!(compose_title(&model("2"), None), "2");
        assert_eq!(compose_title(&model(""), None), "");
        assert_eq!(compose_title(&model(""), fragment), "dentist 40m");
        assert_eq!(
            compose_title(&model("\u{2013}"), fragment),
            "\u{2013} · dentist 40m"
        );
        assert_eq!(compose_title(&model("\u{2013}"), None), "\u{2013}");
        assert_eq!(compose_title(&model("99+"), None), "99+");
        assert_eq!(compose_title(&model("2"), Some("  ")), "2");
        assert_eq!(compose_title(&json!({}), fragment), "dentist 40m");
        for junk in ["0", "1000", "hello"] {
            assert_eq!(count_title(&model(junk)), None);
        }
    }

    #[test]
    fn dropdown_without_calendar_keeps_todays_next_event() {
        assert_eq!(
            compose_menu(&model("2"), &[]),
            vec![
                text("2 things need you"),
                link("Pay rent · Overdue", "/tasks?task=t1"),
                text("Escape"),
                MenuEntry::Separator,
                link("Next: Standup · 11:00 AM", "/calendar?event=e1"),
                link("$420 left", "/finances"),
                text("Handled for you: 4"),
                MenuEntry::Separator,
                text("Tasks · checked 9:55 AM"),
                MenuEntry::Separator,
                link("Open Today", "/today"),
            ]
        );
    }

    #[test]
    fn dropdown_with_calendar_puts_events_between_and_drops_next_event() {
        let row = ForeignRow {
            id: "calendar:e1".into(),
            text: "Dentist · 40m".into(),
            enabled: true,
        };
        let entries = compose_menu(&model("2"), std::slice::from_ref(&row));
        assert_eq!(
            entries,
            vec![
                text("2 things need you"),
                link("Pay rent · Overdue", "/tasks?task=t1"),
                text("Escape"),
                MenuEntry::Separator,
                MenuEntry::Foreign(row),
                MenuEntry::Separator,
                link("$420 left", "/finances"),
                text("Handled for you: 4"),
                MenuEntry::Separator,
                text("Tasks · checked 9:55 AM"),
                MenuEntry::Separator,
                link("Open Today", "/today"),
            ]
        );
        assert!(!entries
            .iter()
            .any(|e| matches!(e, MenuEntry::Link(t, _) if t.starts_with("Next:"))));
    }

    #[test]
    fn signed_out_and_odd_models_render_safely() {
        assert!(compose_menu(&json!({}), &[]).is_empty());
        let long = json!({"top":[{"kind":"text","text":"x".repeat(200)},{"kind":"mystery","text":"no"}],
            "nextEvent":null,"bottom":[{"kind":"separator","text":""}]});
        let entries = compose_menu(&long, &[]);
        assert_eq!(entries.len(), 1);
        match &entries[0] {
            MenuEntry::Text(text) => {
                assert_eq!(text.chars().count(), 96);
                assert!(text.ends_with('…'));
            }
            other => panic!("unexpected {other:?}"),
        }
        assert_eq!(tooltip(&json!({})), "nohmi");
    }

    #[test]
    fn calendar_rows_need_the_calendar_prefix() {
        let rogue = ForeignRow {
            id: "open".into(),
            text: "Sneaky".into(),
            enabled: true,
        };
        let entries = compose_menu(&model("2"), &[rogue]);
        assert!(!entries.iter().any(|e| matches!(e, MenuEntry::Foreign(_))));
        // With no valid Calendar row, Today keeps its own next event.
        assert!(entries
            .iter()
            .any(|e| matches!(e, MenuEntry::Link(t, _) if t.starts_with("Next:"))));
    }

    #[test]
    fn structure_ignores_text_but_not_ids_or_kinds() {
        let a = compose_menu(&model("2"), &[]);
        let mut changed = model("2");
        changed["bottom"][3]["text"] = json!("Tasks · checked 10:01 AM");
        let b = compose_menu(&changed, &[]);
        assert_ne!(a, b);
        assert!(same_structure(&a, &b));
        let mut moved = model("2");
        moved["top"][1]["path"] = json!("/tasks?task=t2");
        assert!(!same_structure(&a, &compose_menu(&moved, &[])));
        assert!(!same_structure(&a, &a[1..]));
        assert_eq!(entry_id(4, &MenuEntry::Separator), None);
        assert_eq!(entry_text(&a[0]), "2 things need you");
    }

    #[test]
    fn older_menu_updates_are_dropped() {
        let mut sequence = MenuSequence::default();
        assert!(sequence.accept(Some(2)));
        assert!(!sequence.accept(Some(1)));
        assert!(!sequence.accept(Some(2)));
        assert!(!sequence.accept(None));
        assert!(sequence.accept(Some(3)));
    }

    #[test]
    fn link_ids_open_only_safe_routes() {
        let id = link_id(2, "/mail?thread=m1");
        assert_eq!(route_for_id(&id), Some("/mail?thread=m1"));
        assert_eq!(route_for_id(&link_id(0, "/reviews")), Some("/reviews"));
        assert_eq!(route_for_id("today-open:2://evil.test"), None);
        assert_eq!(route_for_id("today-text:1"), None);
        assert_eq!(route_for_id("calendar:e1"), None);
        assert_eq!(route_for_id("open"), None);
    }
}
