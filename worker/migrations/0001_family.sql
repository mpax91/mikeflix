-- Family app tables. Everything is prefixed fam_ so it can never collide
-- with a MikeOS table in the shared mikeos-db database.

-- "Can you add …?" requests. One row per wanted title; others +1 it.
CREATE TABLE IF NOT EXISTS fam_requests (
  id            TEXT PRIMARY KEY,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  title         TEXT NOT NULL,
  year          INTEGER,
  media_type    TEXT NOT NULL DEFAULT 'movie',   -- movie | show | unknown
  tmdb_id       INTEGER,
  poster_url    TEXT,                            -- TMDB poster (public CDN), when known
  overview      TEXT,
  requested_by  TEXT NOT NULL,                   -- first name typed on the device
  note          TEXT,
  votes         INTEGER NOT NULL DEFAULT 1,
  voters        TEXT NOT NULL DEFAULT '',        -- comma-joined names, for "+ Mom, Dad"
  status        TEXT NOT NULL DEFAULT 'requested', -- requested | working | added | declined
  status_note   TEXT,
  added_item_id TEXT,                            -- plex_items.id once it lands
  ip_hash       TEXT
);
CREATE INDEX IF NOT EXISTS idx_fam_requests_status ON fam_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_fam_requests_tmdb ON fam_requests(tmdb_id);

-- "Something's wrong with this" reports on a movie, show or episode.
CREATE TABLE IF NOT EXISTS fam_reports (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  item_id      TEXT NOT NULL,       -- plex_items.id (movie, show or episode)
  item_label   TEXT NOT NULL,       -- "The Office · S3E4 · The Coup"
  category     TEXT NOT NULL,       -- wrong_episode | quality | audio_sync | subtitles | language | wont_play | wrong_info | other
  note         TEXT,
  reported_by  TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open',  -- open | fixed | wont_fix
  resolved_at  TEXT,
  ip_hash      TEXT
);
CREATE INDEX IF NOT EXISTS idx_fam_reports_status ON fam_reports(status, created_at);

-- Simple sliding-window rate limit so an open app can't be used to spam
-- Mike's inbox. bucket = action + hashed IP + hour.
CREATE TABLE IF NOT EXISTS fam_rate (
  bucket TEXT PRIMARY KEY,
  hits   INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
