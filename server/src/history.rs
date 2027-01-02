use std::{
    fs,
    net::IpAddr,
    path::{Path, PathBuf},
    sync::mpsc::{Receiver, SyncSender, sync_channel},
    thread,
    time::Duration,
};

use rusqlite::{Connection, OpenFlags, Row, Transaction, params};
use serde::Serialize;

use crate::{
    intruders::Intruder,
    store::{KeyHash, StoreResult},
};

const DATABASE: &str = "stats.db";
const WAITING_ENTRIES: usize = 4096;
const ENTRIES_PER_TRANSACTION: usize = 512;
const DAY_SECONDS: i64 = 86_400;
/// Names and addresses of players, which only events and open questions need.
const PERSONAL_KEPT_SECONDS: i64 = 14 * DAY_SECONDS;
const INTRUDERS_KEPT_SECONDS: i64 = 90 * DAY_SECONDS;
const COUNTS_KEPT_SECONDS: i64 = 400 * DAY_SECONDS;
/// A flood pushes out old rows instead of filling the disk.
const MOST_ROWS: i64 = 200_000;
/// Reached only when a flood outruns the hourly cleaning. With pages of 4 KiB this is 512 MiB.
const MAX_DATABASE_PAGES: u32 = 131_072;
const CLEAN_INTERVAL_SECONDS: i64 = 3600;
const REPORTED_DAYS: i64 = 30;
const REPORTED_HOURS: i64 = 48;
const RANKED_ROWS: u32 = 8;
/// A scanner that makes up endless paths cannot push out what the others tried.
const MOST_PATHS_PER_INTRUDER: u32 = 1000;

/// Each entry runs once, in order. Add to the end and never change one that has been released.
const MIGRATIONS: [&str; 2] = [
    "
    CREATE TABLE visits (
        id INTEGER PRIMARY KEY,
        page BLOB NOT NULL UNIQUE,
        visitor BLOB NOT NULL,
        device TEXT NOT NULL,
        city TEXT NOT NULL,
        country TEXT NOT NULL,
        address TEXT,
        started_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        ended_at INTEGER
    ) STRICT;
    CREATE INDEX visits_by_start ON visits (started_at);
    CREATE INDEX open_visits ON visits (id) WHERE ended_at IS NULL;
    CREATE TABLE rides (
        id INTEGER PRIMARY KEY,
        visit_id INTEGER NOT NULL REFERENCES visits (id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        route TEXT NOT NULL,
        bike TEXT NOT NULL,
        is_in_room INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        UNIQUE (visit_id, number)
    ) STRICT;
    CREATE INDEX rides_by_start ON rides (started_at);
    CREATE INDEX open_rides ON rides (id) WHERE ended_at IS NULL;
    CREATE TABLE events (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        name TEXT NOT NULL,
        detail TEXT NOT NULL,
        visitor TEXT NOT NULL,
        rider TEXT NOT NULL,
        device TEXT NOT NULL,
        city TEXT NOT NULL,
        address TEXT NOT NULL
    ) STRICT;
    CREATE INDEX events_by_time ON events (at);
    CREATE TABLE intruders (
        address TEXT PRIMARY KEY,
        city TEXT NOT NULL,
        country TEXT NOT NULL,
        device TEXT NOT NULL,
        first_at INTEGER NOT NULL,
        last_at INTEGER NOT NULL,
        hits INTEGER NOT NULL,
        last_path TEXT NOT NULL,
        bait TEXT NOT NULL,
        took_bait INTEGER NOT NULL,
        used_bait INTEGER NOT NULL,
        bait_given_to TEXT
    ) STRICT;
    CREATE TABLE samples (
        at INTEGER PRIMARY KEY,
        in_menu INTEGER NOT NULL,
        alone INTEGER NOT NULL,
        in_rooms INTEGER NOT NULL
    ) STRICT;
",
    "
    CREATE TABLE intruder_paths (
        id INTEGER PRIMARY KEY,
        address TEXT NOT NULL,
        path TEXT NOT NULL,
        hits INTEGER NOT NULL,
        first_at INTEGER NOT NULL,
        last_at INTEGER NOT NULL,
        UNIQUE (address, path)
    ) STRICT;
    INSERT INTO intruder_paths (address, path, hits, first_at, last_at)
    SELECT address, last_path, 1, last_at, last_at FROM intruders;
",
];

/// Random bytes a phone makes for each page load, so a visit survives a lost connection.
pub type PageKey = [u8; 16];

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Event {
    pub at: i64,
    pub name: String,
    pub detail: String,
    /// Empty when the server cannot tell who it was.
    pub visitor: String,
    /// The name they ride under. Empty until they start a ride.
    pub rider: String,
    pub device: String,
    pub city: String,
    pub address: String,
}

pub enum Entry {
    VisitStarted {
        page: PageKey,
        visitor: KeyHash,
        device: &'static str,
        city: String,
        country: String,
        address: String,
        at: i64,
    },
    VisitEnded {
        page: PageKey,
        at: i64,
    },
    RideStarted {
        page: PageKey,
        number: u32,
        route: String,
        bike: String,
        is_in_room: bool,
        at: i64,
    },
    RideEnded {
        page: PageKey,
        at: i64,
    },
    Happened(Event),
    Intruded(Intruder),
    Sampled {
        at: i64,
        in_menu: usize,
        alone: usize,
        in_rooms: usize,
    },
    StillRunning {
        at: i64,
    },
}

#[derive(Debug, PartialEq, Serialize)]
pub struct TriedPath {
    pub path: String,
    pub hits: u32,
    pub first_at: i64,
    pub last_at: i64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Day {
    pub day: String,
    pub riders: u32,
    pub rides: u32,
    pub rides_in_rooms: u32,
    pub mean_ride_seconds: f64,
    pub peak: u32,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Hour {
    pub starts_at: i64,
    pub peak: u32,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Ranked {
    pub name: String,
    pub count: u32,
}

#[derive(Debug, Serialize)]
pub struct Report {
    pub days: Vec<Day>,
    pub hours: Vec<Hour>,
    pub routes: Vec<Ranked>,
    pub bikes: Vec<Ranked>,
    pub devices: Vec<Ranked>,
    pub cities: Vec<Ranked>,
}

/// Writes happen on their own thread, so a slow disk never holds up a ride.
pub struct History {
    database: PathBuf,
    entries: SyncSender<Entry>,
}

impl History {
    pub fn open(folder: &Path, now: i64) -> StoreResult<Self> {
        fs::create_dir_all(folder)?;
        let database = folder.join(DATABASE);
        let mut connection = Connection::open(&database)?;
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.pragma_update(None, "journal_mode", "wal")?;
        connection.pragma_update(None, "synchronous", "normal")?;
        connection.pragma_update(None, "foreign_keys", true)?;
        connection.query_row(
            &format!("PRAGMA max_page_count = {MAX_DATABASE_PAGES}"),
            [],
            |_| Ok(()),
        )?;
        prepare(&mut connection)?;
        clean(&connection, now, MOST_ROWS)?;
        let (entries, waiting) = sync_channel(WAITING_ENTRIES);
        thread::Builder::new()
            .name("history".into())
            .spawn(move || write_entries(connection, &waiting))?;
        Ok(Self { database, entries })
    }

    /// An entry is dropped when the disk is far behind, because riding matters more than counting.
    pub fn add(&self, entry: Entry) {
        if self.entries.try_send(entry).is_err() {
            eprintln!("history is behind, so an entry was dropped");
        }
    }

    pub fn latest_events(&self, most: usize) -> StoreResult<Vec<Event>> {
        let connection = self.reader()?;
        let mut statement = connection.prepare(
            "SELECT at, name, detail, visitor, rider, device, city, address FROM events ORDER BY id DESC LIMIT ?1",
        )?;
        let events = statement.query_map([most as i64], |row| {
            Ok(Event {
                at: row.get(0)?,
                name: row.get(1)?,
                detail: row.get(2)?,
                visitor: row.get(3)?,
                rider: row.get(4)?,
                device: row.get(5)?,
                city: row.get(6)?,
                address: row.get(7)?,
            })
        })?;
        Ok(events.collect::<Result<_, _>>()?)
    }

    pub fn intruders(&self) -> StoreResult<Vec<Intruder>> {
        let connection = self.reader()?;
        let mut statement = connection.prepare(
            "SELECT address, city, country, device, first_at, last_at, hits, last_path,
                 bait, took_bait, used_bait, bait_given_to
             FROM intruders",
        )?;
        let mut rows = statement.query([])?;
        let mut intruders = Vec::new();
        while let Some(row) = rows.next()? {
            intruders.push(Intruder {
                address: row.get::<_, String>(0)?.parse()?,
                city: row.get(1)?,
                country: row.get(2)?,
                device: row.get(3)?,
                first_at: row.get(4)?,
                last_at: row.get(5)?,
                hits: row.get(6)?,
                last_path: row.get(7)?,
                bait: row.get(8)?,
                took_bait: row.get(9)?,
                used_bait: row.get(10)?,
                bait_given_to: row
                    .get::<_, Option<String>>(11)?
                    .map(|address| address.parse())
                    .transpose()?,
            });
        }
        Ok(intruders)
    }

    pub fn tried_paths(&self, address: IpAddr) -> StoreResult<Vec<TriedPath>> {
        let connection = self.reader()?;
        let mut statement = connection.prepare(
            "SELECT path, hits, first_at, last_at FROM intruder_paths
             WHERE address = ?1 ORDER BY last_at DESC, id DESC",
        )?;
        let paths = statement.query_map([address.to_string()], |row| {
            Ok(TriedPath {
                path: row.get(0)?,
                hits: row.get(1)?,
                first_at: row.get(2)?,
                last_at: row.get(3)?,
            })
        })?;
        Ok(paths.collect::<Result<_, _>>()?)
    }

    /// Days start at midnight in the time zone of whoever reads the report.
    pub fn report(&self, now: i64, utc_offset_minutes: i32) -> StoreResult<Report> {
        let connection = self.reader()?;
        let offset = i64::from(utc_offset_minutes) * 60;
        let today = (now + offset).div_euclid(DAY_SECONDS);
        let since = (today - REPORTED_DAYS + 1) * DAY_SECONDS - offset;
        let ranked = |sql: &str| -> rusqlite::Result<Vec<Ranked>> {
            connection
                .prepare(sql)?
                .query_map(params![since, RANKED_ROWS], |row| {
                    Ok(Ranked {
                        name: row.get(0)?,
                        count: row.get(1)?,
                    })
                })?
                .collect()
        };
        Ok(Report {
            days: connection
                .prepare(
                    "WITH ridden AS (
                         SELECT date(rides.started_at + ?2, 'unixepoch') AS day, visits.visitor, is_in_room,
                             coalesce(rides.ended_at, ?3) - rides.started_at AS seconds
                         FROM rides JOIN visits ON visits.id = visit_id
                         WHERE rides.started_at >= ?1
                     ), peaks AS (
                         SELECT date(at + ?2, 'unixepoch') AS day, max(alone + in_rooms) AS peak
                         FROM samples WHERE at >= ?1 GROUP BY 1
                     )
                     SELECT day, count(DISTINCT visitor), count(*), sum(is_in_room), avg(seconds),
                         coalesce((SELECT peak FROM peaks WHERE peaks.day = ridden.day), 0)
                     FROM ridden GROUP BY day ORDER BY day",
                )?
                .query_map(params![since, offset, now], day_of)?
                .collect::<Result<_, _>>()?,
            hours: connection
                .prepare(
                    "SELECT at / 3600 * 3600, max(alone + in_rooms) FROM samples
                     WHERE at >= ?1 GROUP BY 1 ORDER BY 1",
                )?
                .query_map([now - REPORTED_HOURS * 3600], |row| {
                    Ok(Hour {
                        starts_at: row.get(0)?,
                        peak: row.get(1)?,
                    })
                })?
                .collect::<Result<_, _>>()?,
            routes: ranked(
                "SELECT route, count(*) FROM rides WHERE started_at >= ?1
                 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ?2",
            )?,
            bikes: ranked(
                "SELECT bike, count(*) FROM rides WHERE started_at >= ?1
                 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ?2",
            )?,
            devices: ranked(
                "SELECT device, count(DISTINCT visitor) FROM visits WHERE started_at >= ?1
                 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ?2",
            )?,
            cities: ranked(
                "SELECT city, count(DISTINCT visitor) FROM visits WHERE started_at >= ?1 AND city <> ''
                 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ?2",
            )?,
        })
    }

    fn reader(&self) -> rusqlite::Result<Connection> {
        let connection =
            Connection::open_with_flags(&self.database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        connection.busy_timeout(Duration::from_secs(5))?;
        Ok(connection)
    }
}

fn day_of(row: &Row) -> rusqlite::Result<Day> {
    Ok(Day {
        day: row.get(0)?,
        riders: row.get(1)?,
        rides: row.get(2)?,
        rides_in_rooms: row.get(3)?,
        mean_ride_seconds: row.get(4)?,
        peak: row.get(5)?,
    })
}

fn prepare(connection: &mut Connection) -> StoreResult<()> {
    let version: u32 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let missing = MIGRATIONS
        .get(version as usize..)
        .ok_or("the statistics were made by a newer server")?;
    let transaction = connection.transaction()?;
    for migration in missing {
        transaction.execute_batch(migration)?;
    }
    transaction.pragma_update(None, "user_version", MIGRATIONS.len() as u32)?;
    transaction.commit()?;
    // A server that was killed could not end the visits it had open.
    connection.execute_batch(
        "UPDATE rides SET ended_at = max(started_at, (SELECT last_seen_at FROM visits WHERE id = visit_id))
         WHERE ended_at IS NULL;
         UPDATE visits SET ended_at = last_seen_at WHERE ended_at IS NULL;",
    )?;
    Ok(())
}

fn clean(connection: &Connection, now: i64, most_rows: i64) -> rusqlite::Result<()> {
    connection.execute(
        "UPDATE visits SET address = NULL WHERE address IS NOT NULL AND last_seen_at < ?1",
        [now - PERSONAL_KEPT_SECONDS],
    )?;
    for table in ["intruders", "intruder_paths"] {
        connection.execute(
            &format!("DELETE FROM {table} WHERE last_at < ?1"),
            [now - INTRUDERS_KEPT_SECONDS],
        )?;
    }
    connection.execute(
        "DELETE FROM events WHERE at < ?1",
        [now - PERSONAL_KEPT_SECONDS],
    )?;
    for (table, time) in [("samples", "at"), ("visits", "last_seen_at")] {
        connection.execute(
            &format!("DELETE FROM {table} WHERE {time} < ?1"),
            [now - COUNTS_KEPT_SECONDS],
        )?;
    }
    for table in ["events", "visits", "rides", "intruder_paths"] {
        connection.execute(
            &format!("DELETE FROM {table} WHERE id <= (SELECT max(id) FROM {table}) - ?1"),
            [most_rows],
        )?;
    }
    Ok(())
}

fn write_entries(mut connection: Connection, waiting: &Receiver<Entry>) {
    let mut clean_at = 0;
    while let Ok(first) = waiting.recv() {
        let mut latest = 0;
        let written = connection.transaction().and_then(|transaction| {
            let more = waiting.try_iter().take(ENTRIES_PER_TRANSACTION);
            for entry in std::iter::once(first).chain(more) {
                if let Entry::StillRunning { at } = entry {
                    latest = at;
                }
                write(&transaction, entry)?;
            }
            transaction.commit()
        });
        let cleaned = if latest > clean_at {
            clean_at = latest + CLEAN_INTERVAL_SECONDS;
            clean(&connection, latest, MOST_ROWS)
        } else {
            Ok(())
        };
        if let Err(error) = written.and(cleaned) {
            eprintln!("history failed: {error}");
        }
    }
}

fn write(transaction: &Transaction, entry: Entry) -> rusqlite::Result<()> {
    let run = |sql: &str, values: &[&dyn rusqlite::ToSql]| {
        transaction.prepare_cached(sql)?.execute(values).map(|_| ())
    };
    match entry {
        Entry::VisitStarted {
            page,
            visitor,
            device,
            city,
            country,
            address,
            at,
        } => run(
            "INSERT INTO visits (page, visitor, device, city, country, address, started_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT (page) DO UPDATE SET ended_at = NULL, last_seen_at = ?7,
                 address = excluded.address, city = excluded.city, country = excluded.country",
            params![page, visitor, device, city, country, address, at],
        ),
        Entry::VisitEnded { page, at } => run(
            "UPDATE visits SET ended_at = ?2, last_seen_at = ?2 WHERE page = ?1",
            params![page, at],
        ),
        Entry::RideStarted {
            page,
            number,
            route,
            bike,
            is_in_room,
            at,
        } => run(
            "INSERT INTO rides (visit_id, number, route, bike, is_in_room, started_at)
             SELECT id, ?2, ?3, ?4, ?5, ?6 FROM visits WHERE page = ?1
             ON CONFLICT (visit_id, number) DO UPDATE SET ended_at = NULL",
            params![page, number, route, bike, is_in_room, at],
        ),
        Entry::RideEnded { page, at } => run(
            "UPDATE rides SET ended_at = max(started_at, ?2)
             WHERE ended_at IS NULL AND visit_id = (SELECT id FROM visits WHERE page = ?1)",
            params![page, at],
        ),
        Entry::Happened(event) => run(
            "INSERT INTO events (at, name, detail, visitor, rider, device, city, address)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                event.at,
                event.name,
                event.detail,
                event.visitor,
                event.rider,
                event.device,
                event.city,
                event.address
            ],
        ),
        Entry::Intruded(intruder) => {
            let address = intruder.address.to_string();
            run(
                "INSERT OR REPLACE INTO intruders (address, city, country, device, first_at, last_at,
                     hits, last_path, bait, took_bait, used_bait, bait_given_to)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    address,
                    intruder.city,
                    intruder.country,
                    intruder.device,
                    intruder.first_at,
                    intruder.last_at,
                    intruder.hits,
                    intruder.last_path,
                    intruder.bait,
                    intruder.took_bait,
                    intruder.used_bait,
                    intruder.bait_given_to.map(|address| address.to_string())
                ],
            )?;
            run(
                "INSERT INTO intruder_paths (address, path, hits, first_at, last_at)
                 SELECT ?1, ?2, 1, ?3, ?3
                 WHERE (SELECT count(*) FROM intruder_paths WHERE address = ?1) < ?4
                     OR EXISTS (SELECT 1 FROM intruder_paths WHERE address = ?1 AND path = ?2)
                 ON CONFLICT (address, path) DO UPDATE SET hits = hits + 1, last_at = excluded.last_at",
                params![
                    address,
                    intruder.last_path,
                    intruder.last_at,
                    MOST_PATHS_PER_INTRUDER
                ],
            )
        }
        Entry::Sampled {
            at,
            in_menu,
            alone,
            in_rooms,
        } => run(
            "INSERT OR REPLACE INTO samples (at, in_menu, alone, in_rooms) VALUES (?1, ?2, ?3, ?4)",
            params![at, in_menu as i64, alone as i64, in_rooms as i64],
        ),
        Entry::StillRunning { at } => run(
            "UPDATE visits SET last_seen_at = ?1 WHERE ended_at IS NULL",
            params![at],
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Midnight at the start of 15 January 2027, in UTC.
    const NOW: i64 = 1_799_971_200;
    const PAGE: PageKey = [1; 16];

    fn visit(page: PageKey, visitor: u8, at: i64) -> Entry {
        Entry::VisitStarted {
            page,
            visitor: [visitor; 32],
            device: "Android",
            city: "Bandung".into(),
            country: "ID".into(),
            address: "203.0.113.7".into(),
            at,
        }
    }

    fn ride(page: PageKey, number: u32, is_in_room: bool, at: i64) -> Entry {
        Entry::RideStarted {
            page,
            number,
            route: "puncak".into(),
            bike: "matic".into(),
            is_in_room,
            at,
        }
    }

    fn write_all(history: &History, entries: impl IntoIterator<Item = Entry>) {
        for entry in entries {
            history.add(entry);
        }
        let marker = Event {
            at: NOW,
            name: "written".into(),
            ..Event::default()
        };
        let before = count(history, "SELECT count(*) FROM events");
        history.add(Entry::Happened(marker));
        for _ in 0..200 {
            if count(history, "SELECT count(*) FROM events") > before {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("the entries were not written");
    }

    fn count(history: &History, sql: &str) -> i64 {
        let connection = history.reader().unwrap();
        connection.query_row(sql, [], |row| row.get(0)).unwrap()
    }

    #[test]
    fn a_day_counts_people_once_and_rides_every_time() {
        let folder = tempfile::tempdir().unwrap();
        let history = History::open(folder.path(), NOW).unwrap();
        write_all(
            &history,
            [
                visit(PAGE, 1, NOW),
                ride(PAGE, 1, false, NOW),
                Entry::RideEnded {
                    page: PAGE,
                    at: NOW + 60,
                },
                ride(PAGE, 2, true, NOW + 100),
                Entry::RideEnded {
                    page: PAGE,
                    at: NOW + 280,
                },
                visit([2; 16], 1, NOW + 300),
                ride([2; 16], 1, false, NOW + 300),
                Entry::RideEnded {
                    page: [2; 16],
                    at: NOW + 360,
                },
                Entry::Sampled {
                    at: NOW + 60,
                    in_menu: 9,
                    alone: 2,
                    in_rooms: 3,
                },
            ],
        );
        let report = history.report(NOW + 400, 0).unwrap();
        assert_eq!(
            report.days,
            [Day {
                day: "2027-01-15".into(),
                riders: 1,
                rides: 3,
                rides_in_rooms: 1,
                mean_ride_seconds: 100.0,
                peak: 5,
            }]
        );
        assert_eq!(report.hours[0].peak, 5);
        assert_eq!(
            (&*report.cities[0].name, report.cities[0].count),
            ("Bandung", 1)
        );
        let west = history.report(NOW + 400, -60).unwrap();
        assert_eq!(west.days[0].day, "2027-01-14");
    }

    #[test]
    fn a_reconnect_continues_the_same_visit_and_ride() {
        let folder = tempfile::tempdir().unwrap();
        let history = History::open(folder.path(), NOW).unwrap();
        write_all(
            &history,
            [
                visit(PAGE, 1, NOW),
                ride(PAGE, 1, true, NOW),
                Entry::RideEnded {
                    page: PAGE,
                    at: NOW + 60,
                },
                Entry::VisitEnded {
                    page: PAGE,
                    at: NOW + 60,
                },
                visit(PAGE, 1, NOW + 70),
                ride(PAGE, 1, true, NOW + 70),
                Entry::RideEnded {
                    page: PAGE,
                    at: NOW + 120,
                },
            ],
        );
        let report = history.report(NOW + 200, 0).unwrap();
        assert_eq!(report.days[0].rides, 1);
        assert_eq!(report.days[0].mean_ride_seconds, 120.0);
        assert_eq!(count(&history, "SELECT count(*) FROM visits"), 1);
    }

    #[test]
    fn a_flood_pushes_out_the_oldest_visits_with_their_rides() {
        let folder = tempfile::tempdir().unwrap();
        let history = History::open(folder.path(), NOW).unwrap();
        for page in 1..=5 {
            write_all(
                &history,
                [visit([page; 16], page, NOW), ride([page; 16], 1, true, NOW)],
            );
        }
        let connection = Connection::open(&history.database).unwrap();
        connection
            .pragma_update(None, "foreign_keys", true)
            .unwrap();
        clean(&connection, NOW, 2).unwrap();
        for table in ["visits", "rides", "events"] {
            assert_eq!(
                count(&history, &format!("SELECT count(*) FROM {table}")),
                2,
                "{table}"
            );
        }
        assert_eq!(count(&history, "SELECT min(visit_id) FROM rides"), 4);
        clean(&connection, NOW + COUNTS_KEPT_SECONDS + 1, 2).unwrap();
        assert_eq!(count(&history, "SELECT count(*) FROM visits"), 0);
    }

    #[test]
    fn a_killed_server_ends_its_visits_at_the_last_sign_of_life() {
        let folder = tempfile::tempdir().unwrap();
        let history = History::open(folder.path(), NOW).unwrap();
        write_all(
            &history,
            [
                visit(PAGE, 1, NOW),
                ride(PAGE, 1, false, NOW),
                Entry::StillRunning { at: NOW + 90 },
            ],
        );
        drop(history);
        let history = History::open(folder.path(), NOW + 5000).unwrap();
        assert_eq!(count(&history, "SELECT ended_at FROM visits"), NOW + 90);
        assert_eq!(count(&history, "SELECT ended_at FROM rides"), NOW + 90);
        assert_eq!(history.latest_events(5).unwrap()[0].name, "written");
    }

    fn intruder(path: &str, at: i64) -> Intruder {
        Intruder {
            address: "203.0.113.7".parse().unwrap(),
            city: String::new(),
            country: "NL".into(),
            device: "Linux".into(),
            first_at: at,
            last_at: at,
            hits: 1,
            last_path: path.into(),
            bait: String::new(),
            took_bait: false,
            used_bait: false,
            bait_given_to: None,
        }
    }

    #[test]
    fn every_path_an_intruder_tried_is_counted_up_to_a_limit() {
        let folder = tempfile::tempdir().unwrap();
        let history = History::open(folder.path(), NOW).unwrap();
        let tries = (0..=MOST_PATHS_PER_INTRUDER).map(|index| format!("/{index}.php"));
        write_all(
            &history,
            tries.map(|path| Entry::Intruded(intruder(&path, NOW))),
        );
        write_all(&history, [Entry::Intruded(intruder("/0.php", NOW + 60))]);
        let address = intruder("/", NOW).address;
        let paths = history.tried_paths(address).unwrap();
        assert_eq!(paths.len(), MOST_PATHS_PER_INTRUDER as usize);
        assert_eq!(
            paths[0],
            TriedPath {
                path: "/0.php".into(),
                hits: 2,
                first_at: NOW,
                last_at: NOW + 60,
            }
        );
        let other = "203.0.113.8".parse().unwrap();
        assert_eq!(history.tried_paths(other).unwrap(), []);

        let connection = Connection::open(&history.database).unwrap();
        clean(&connection, NOW + INTRUDERS_KEPT_SECONDS + 1, MOST_ROWS).unwrap();
        assert_eq!(history.tried_paths(address).unwrap().len(), 1);
    }

    #[test]
    fn statistics_from_before_paths_were_kept_start_with_the_last_one() {
        let folder = tempfile::tempdir().unwrap();
        let old = Connection::open(folder.path().join(DATABASE)).unwrap();
        old.execute_batch(MIGRATIONS[0]).unwrap();
        old.pragma_update(None, "user_version", 1).unwrap();
        old.execute(
            "INSERT INTO intruders VALUES ('203.0.113.7', '', '', '', ?1, ?1, 878, '/.env', '', 1, 0, NULL)",
            [NOW],
        )
        .unwrap();
        drop(old);
        let history = History::open(folder.path(), NOW).unwrap();
        assert_eq!(history.intruders().unwrap()[0].hits, 878);
        let paths = history.tried_paths("203.0.113.7".parse().unwrap()).unwrap();
        assert_eq!((&*paths[0].path, paths[0].hits), ("/.env", 1));
    }

    #[test]
    fn addresses_are_forgotten_after_two_weeks() {
        let folder = tempfile::tempdir().unwrap();
        let history = History::open(folder.path(), NOW).unwrap();
        write_all(&history, [visit(PAGE, 1, NOW)]);
        let with_address = "SELECT count(address) FROM visits";
        assert_eq!(count(&history, with_address), 1);
        let later = NOW + PERSONAL_KEPT_SECONDS + DAY_SECONDS;
        history.add(Entry::VisitEnded {
            page: PAGE,
            at: NOW + 60,
        });
        history.add(Entry::StillRunning { at: later });
        for _ in 0..200 {
            if count(&history, with_address) == 0 {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(count(&history, with_address), 0);
        assert_eq!(count(&history, "SELECT count(*) FROM visits"), 1);
    }
}
