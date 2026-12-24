-- One row per counter: visitors:all, visitors:YYYY-MM-DD, views:all, views:YYYY-MM-DD, views:<page>:YYYY-MM-DD
CREATE TABLE IF NOT EXISTS counts (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);
