-- Anonymous daily totals for the owner's stats page (src/stats.js). No user ids, addresses or IPs: one number per day and metric.
CREATE TABLE IF NOT EXISTS daily_stats (
  day    TEXT NOT NULL,   -- YYYY-MM-DD (UTC)
  metric TEXT NOT NULL,
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
-- What can still be told from existing rows. Emails, sign-ins and AI uses start at 'counting' (the day this ran).
INSERT OR IGNORE INTO daily_stats SELECT substr(created_at, 1, 10), 'signup', COUNT(*) FROM users GROUP BY 1;
INSERT OR IGNORE INTO daily_stats SELECT substr(created_at, 1, 10), 'poll', COUNT(*) FROM polls GROUP BY 1;
INSERT OR IGNORE INTO daily_stats SELECT substr(created_at, 1, 10), 'answer', COUNT(*) FROM responses GROUP BY 1;
INSERT OR IGNORE INTO daily_stats VALUES (date('now'), 'counting', 1);
