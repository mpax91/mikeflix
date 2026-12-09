-- "Can I get access?" requests from friends who can't play yet.
CREATE TABLE IF NOT EXISTS fam_access (
  id             TEXT PRIMARY KEY,
  created_at     TEXT NOT NULL,
  name           TEXT NOT NULL,
  plex_user      TEXT NOT NULL,      -- Plex username or email to share with
  verified       INTEGER NOT NULL DEFAULT 0, -- 1 = came from their signed-in Plex account
  note           TEXT,
  status         TEXT NOT NULL DEFAULT 'open', -- open | shared | declined
  mikeos_task_id TEXT,
  ip_hash        TEXT
);
