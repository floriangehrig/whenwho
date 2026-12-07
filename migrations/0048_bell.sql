-- Notification bell (docs/features/notifications.md): what this account has read in the bell.
-- JSON { t: ISO time = everything up to here is read (Mark all read), r: ['e123', 'c456'] = rows read one by one after that }.
ALTER TABLE users ADD COLUMN bell TEXT NOT NULL DEFAULT '';
