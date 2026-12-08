-- Local-dev stand-ins for the MikeOS tables this Worker reads.
CREATE TABLE IF NOT EXISTS plex_libraries (id TEXT PRIMARY KEY, title TEXT NOT NULL, library_type TEXT NOT NULL, item_count INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE TABLE IF NOT EXISTS plex_items (id TEXT PRIMARY KEY, library_id TEXT NOT NULL, parent_id TEXT, type TEXT NOT NULL, title TEXT NOT NULL, sort_title TEXT, year INTEGER, season_number INTEGER, episode_number INTEGER, guid TEXT, tvdb_id TEXT, summary TEXT, genres TEXT, studio TEXT, thumb_key TEXT, file_path TEXT, duration_ms INTEGER, added_at TEXT, plex_updated_at TEXT, synced_at TEXT NOT NULL, view_count INTEGER, last_viewed_at TEXT, view_offset_ms INTEGER, content_rating TEXT, audience_rating REAL);
CREATE TABLE IF NOT EXISTS tonight_settings (id INTEGER PRIMARY KEY, player1 TEXT, player2 TEXT, machine_id TEXT, updated_at TEXT);
-- Minimal stand-ins for MikeOS's task tables (local dev only).
CREATE TABLE IF NOT EXISTS entities (id TEXT PRIMARY KEY, type TEXT, title TEXT, content TEXT, parent_id TEXT, is_top_level INTEGER, status TEXT, position INTEGER, due_date TEXT, last_touched TEXT, created_at TEXT, updated_at TEXT, search_text TEXT, realm TEXT DEFAULT 'personal');
CREATE TABLE IF NOT EXISTS task_completions (id TEXT PRIMARY KEY, entity_id TEXT, title TEXT, completed_at TEXT, completed_date TEXT);
