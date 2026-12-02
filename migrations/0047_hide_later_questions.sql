-- Settings → Questions → Not open yet: questions that open later (before / after a meeting) are greyed out (0, default) or hidden (1)
-- for the people answering. Organisers always see them.
ALTER TABLE polls ADD COLUMN hide_later INTEGER NOT NULL DEFAULT 0;
