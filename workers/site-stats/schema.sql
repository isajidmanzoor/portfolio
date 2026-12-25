-- One row per counter: visitors:all, visitors:YYYY-MM-DD, views:all, views:YYYY-MM-DD, views:<page>:YYYY-MM-DD
CREATE TABLE IF NOT EXISTS counts (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);

-- Job Center sent-log sync: per person (u = hash of their email), one row per salted hash of
-- something already applied to (address, job link, role at a company, company) and the day.
-- Apply with:  npx wrangler d1 execute site-stats --remote --file schema.sql
CREATE TABLE IF NOT EXISTS sent (u TEXT NOT NULL, h TEXT NOT NULL, d TEXT NOT NULL, PRIMARY KEY (u, h));
