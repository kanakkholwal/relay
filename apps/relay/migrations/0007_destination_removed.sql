-- A removed destination keeps its delivered history for the event pages; it gets nothing new.
ALTER TABLE destinations ADD COLUMN removed_at INTEGER;
