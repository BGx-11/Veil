use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;

#[derive(Serialize, Debug)]
pub struct HistoryItem {
    pub id: i64,
    pub url: String,
    pub title: String,
    pub favicon: Option<String>,
    pub timestamp: i64,
}

#[derive(Deserialize)]
pub struct Cursor {
    timestamp: i64,
    id: i64,
}

#[derive(Clone)]
pub struct HistoryDb(Arc<Mutex<Connection>>);

fn prepare(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(Duration::from_secs(3))?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url TEXT NOT NULL,
            title TEXT NOT NULL,
            favicon TEXT,
            timestamp INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_history_timestamp ON history (timestamp DESC);",
    )
}

pub fn init_db(app: &tauri::AppHandle) -> Result<HistoryDb, Box<dyn std::error::Error>> {
    let directory = app.path().app_data_dir()?;
    std::fs::create_dir_all(&directory)?;
    let conn = Connection::open(directory.join("history.sqlite"))?;
    prepare(&conn)?;
    Ok(HistoryDb(Arc::new(Mutex::new(conn))))
}

fn check_window(label: &str) -> Result<(), String> {
    if label != "main" {
        return Err("History is unavailable in this window.".into());
    }
    Ok(())
}

// Disk IO and waiting for SQLite must not block the window event loop.
async fn run<T: Send + 'static>(
    window: &tauri::Window,
    state: &HistoryDb,
    operation: impl FnOnce(&Connection) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    check_window(window.label())?;
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock().map_err(|_| "History is busy.".to_owned())?;
        operation(&conn).map_err(|_| "Could not access the history database.".to_owned())
    })
    .await
    .map_err(|_| "History task interrupted.".to_owned())?
}

#[tauri::command]
pub async fn add_history(
    window: tauri::Window,
    state: tauri::State<'_, HistoryDb>,
    url: String,
    title: String,
    favicon: Option<String>,
) -> Result<i64, String> {
    let page = url::Url::parse(&url).map_err(|_| "Invalid page address.")?;
    if !matches!(page.scheme(), "http" | "https") {
        return Err("Only web addresses can be saved.".into());
    }
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Check your system clock.")?
        .as_millis() as i64;
    run(&window, &state, move |conn| {
        conn.execute(
            "INSERT INTO history (url, title, favicon, timestamp) VALUES (?1, ?2, ?3, ?4)",
            params![url, title, favicon, timestamp],
        )?;
        Ok(conn.last_insert_rowid())
    })
    .await
}

fn save_title(conn: &Connection, id: i64, url: &str, title: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE history SET title = ?1 WHERE id = ?2 AND url = ?3",
        params![title, id, url],
    )?;
    Ok(())
}

#[tauri::command]
pub async fn set_history_title(
    window: tauri::Window,
    state: tauri::State<'_, HistoryDb>,
    id: i64,
    url: String,
    title: String,
) -> Result<(), String> {
    let title: String = title.trim().chars().take(300).collect();
    if title.is_empty() {
        return Err("Page has no title.".into());
    }
    run(&window, &state, move |conn| save_title(conn, id, &url, &title)).await
}

fn page(
    conn: &Connection,
    query: &str,
    before: Option<Cursor>,
    limit: i64,
) -> rusqlite::Result<Vec<HistoryItem>> {
    // A timestamp can be shared by several visits. The id keeps page boundaries stable
    // even if another tab adds history between requests.
    let cursor = before.unwrap_or(Cursor {
        timestamp: i64::MAX,
        id: i64::MAX,
    });
    let mut stmt = conn.prepare_cached(
        "SELECT id, url, title, favicon, timestamp FROM history
         WHERE (timestamp, id) < (?1, ?2)
           AND (?3 = '' OR instr(lower(title), lower(?3)) OR instr(lower(url), lower(?3)))
         ORDER BY timestamp DESC, id DESC LIMIT ?4",
    )?;
    let rows = stmt.query_map(
        params![
            cursor.timestamp,
            cursor.id,
            query.trim(),
            limit.clamp(1, 1000)
        ],
        |row| {
            Ok(HistoryItem {
                id: row.get(0)?,
                url: row.get(1)?,
                title: row.get(2)?,
                favicon: row.get(3)?,
                timestamp: row.get(4)?,
            })
        },
    )?;
    rows.collect()
}

#[tauri::command]
pub async fn get_history(
    window: tauri::Window,
    state: tauri::State<'_, HistoryDb>,
    limit: i64,
    query: Option<String>,
    before: Option<Cursor>,
) -> Result<Vec<HistoryItem>, String> {
    run(&window, &state, move |conn| {
        page(conn, query.as_deref().unwrap_or_default(), before, limit)
    })
    .await
}

#[tauri::command]
pub async fn clear_history(
    window: tauri::Window,
    state: tauri::State<'_, HistoryDb>,
) -> Result<(), String> {
    run(&window, &state, |conn| {
        conn.execute("DELETE FROM history", []).map(|_| ())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        prepare(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO history (url,title,timestamp) VALUES ('https://example.org/old','Old page 100%',1);
             WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i < 1002)
             INSERT INTO history (url,title,timestamp) SELECT 'https://example.org/' || i,'Tab ' || i,2 FROM seq;",
        ).unwrap();
        conn
    }

    #[test]
    fn search_precedes_limit_and_handles_literal_wildcards() {
        let db = fixture();
        assert_eq!(page(&db, "OLD PAGE", None, 5).unwrap()[0].id, 1);
        assert_eq!(page(&db, "/old", None, 5).unwrap()[0].id, 1);
        assert_eq!(page(&db, "%", None, 5).unwrap().len(), 1);
        assert_eq!(page(&db, "_", None, 5).unwrap().len(), 0);
        assert_eq!(page(&db, "", None, 5000).unwrap().len(), 1000);
    }

    #[test]
    fn concurrent_visits_do_not_shift_the_next_page() {
        let db = fixture();
        let front = page(&db, "", None, 3).unwrap();
        let last = front.last().unwrap();
        db.execute(
            "INSERT INTO history (url,title,timestamp) VALUES ('https://example.org','New',3)",
            [],
        )
        .unwrap();
        let next = page(
            &db,
            "",
            Some(Cursor {
                timestamp: last.timestamp,
                id: last.id,
            }),
            3,
        )
        .unwrap();
        assert_eq!(next[0].id, last.id - 1);
    }

    #[test]
    fn page_titles_are_searchable_and_do_not_recreate_cleared_visits() {
        let conn = Connection::open_in_memory().unwrap();
        prepare(&conn).unwrap();
        conn.execute("INSERT INTO history (url,title,timestamp) VALUES ('https://example.org','',4)", []).unwrap();
        let id = conn.last_insert_rowid();
        save_title(&conn, id, "https://example.org", "Article title").unwrap();
        save_title(&conn, id, "https://example.net", "Unrelated").unwrap();
        assert_eq!(page(&conn, "article", None, 10).unwrap().len(), 1);
        conn.execute("DELETE FROM history", []).unwrap();
        save_title(&conn, id, "https://example.org", "Late update").unwrap();
        assert!(page(&conn, "", None, 10).unwrap().is_empty());
    }

    #[test]
    fn private_windows_cannot_access_history() {
        assert!(check_window("incognito-25").is_err());
        assert!(check_window("main").is_ok());
    }
}
