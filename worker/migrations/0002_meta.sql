-- Extra metadata MikeOS doesn't copy: cast & crew, ratings by source,
-- collections. Filled from the Plex server in batches by the family Worker.
CREATE TABLE IF NOT EXISTS fam_meta (
  id          TEXT PRIMARY KEY,      -- plex_items.id (movie or show)
  thumb_key   TEXT,                  -- snapshot used to notice Plex-side edits
  cast_json   TEXT NOT NULL DEFAULT '[]',   -- [{"n":"Tom Hanks","r":"Woody"}] top billed
  directors   TEXT NOT NULL DEFAULT '',     -- comma-joined
  writers     TEXT NOT NULL DEFAULT '',
  collections TEXT NOT NULL DEFAULT '',
  countries   TEXT NOT NULL DEFAULT '',
  imdb_rating REAL,
  rt_critic   INTEGER,               -- 0–100
  rt_audience INTEGER,               -- 0–100
  tmdb_rating REAL,
  imdb_id     TEXT,
  updated_at  TEXT NOT NULL
);
