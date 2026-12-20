-- Other providers' slow-changing data, refreshed by the daily cron (src/providers): one row per source, its JSON as text.
CREATE TABLE IF NOT EXISTS daily (
  name TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL,
  body TEXT NOT NULL
);
