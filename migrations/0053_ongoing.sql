-- Ongoing polls (kind 'ongoing', docs/features/ongoing-polls.md): one round whose dates roll forward with today.
ALTER TABLE polls ADD COLUMN horizon_days INTEGER NOT NULL DEFAULT 56;  -- how far ahead the calendar reaches
ALTER TABLE polls ADD COLUMN past_mode TEXT NOT NULL DEFAULT 'grey';     -- past days of the month: 'grey' | 'hide'
ALTER TABLE polls ADD COLUMN remind_rules TEXT;                          -- JSON list of reminder rules
ALTER TABLE polls ADD COLUMN remind_state TEXT;                          -- JSON { ruleId: anchor date last sent }
ALTER TABLE polls ADD COLUMN recheck_auto TEXT;                          -- NULL | 'month' | 'meeting': ask "Still all right?" by itself
ALTER TABLE polls ADD COLUMN recheck_at TEXT;                            -- answers saved before this time count half until confirmed
ALTER TABLE responses ADD COLUMN saved TEXT;                             -- JSON list of the last 5 saved entries [{ at, entries }]
