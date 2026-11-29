-- One live calendar link for all my polls (users.feed_token, created on first use; feed_busy_token = its busy-only twin's
-- signature, for lookup), and what each calendar link includes (feed_opts JSON {"m":1,"d":0,"v":0}: meetings, reply-by
-- dates, votes; '' = meetings only).
ALTER TABLE users ADD COLUMN feed_token TEXT;
ALTER TABLE users ADD COLUMN feed_busy_token TEXT;
ALTER TABLE users ADD COLUMN feed_opts TEXT NOT NULL DEFAULT '';
ALTER TABLE poll_folders ADD COLUMN feed_opts TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_feed_token ON users(feed_token);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_feed_busy ON users(feed_busy_token);
