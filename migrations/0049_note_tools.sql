-- Docs tab writing tools (docs/features/notes.md): earlier versions of a note and comments on its text.
CREATE TABLE IF NOT EXISTS note_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id TEXT NOT NULL,
  poll_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  at TEXT NOT NULL,
  adds INTEGER NOT NULL DEFAULT 0,
  dels INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_note_versions_note ON note_versions(note_id, id);
CREATE INDEX IF NOT EXISTS idx_note_versions_poll ON note_versions(poll_id);
CREATE INDEX IF NOT EXISTS idx_note_versions_user ON note_versions(user_id);

CREATE TABLE IF NOT EXISTS note_comments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL,
  poll_id TEXT NOT NULL,
  parent_id TEXT,
  user_id TEXT,
  quote TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_note_comments_note ON note_comments(note_id, created_at);
CREATE INDEX IF NOT EXISTS idx_note_comments_poll ON note_comments(poll_id);
CREATE INDEX IF NOT EXISTS idx_note_comments_user ON note_comments(user_id);
