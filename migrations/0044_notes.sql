-- Docs tab: Markdown notes per poll (a series shares them), and uploaded files (switched off unless an R2 bucket is bound).
CREATE TABLE IF NOT EXISTS poll_notes (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  pos INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_poll_notes_poll ON poll_notes(poll_id, pos);

CREATE TABLE IF NOT EXISTS poll_files (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  note_id TEXT,
  user_id TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_poll_files_poll ON poll_files(poll_id);
CREATE INDEX IF NOT EXISTS idx_poll_files_user ON poll_files(user_id);
