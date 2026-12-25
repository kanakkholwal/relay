-- Start of the current failure streak, so an incident can say "not responding since 02:10".
ALTER TABLE destinations ADD COLUMN failing_since INTEGER;

-- One row per time a destination's circuit opened. Counts (held, delivered after) are derived from deliveries.
CREATE TABLE incidents (
  id TEXT PRIMARY KEY,
  destination_id TEXT NOT NULL REFERENCES destinations (id),
  started_at INTEGER NOT NULL,
  opened_at INTEGER NOT NULL,
  ended_at INTEGER,
  cause TEXT
);
CREATE INDEX incidents_by_destination ON incidents (destination_id, started_at DESC);
CREATE UNIQUE INDEX incidents_one_open ON incidents (destination_id) WHERE ended_at IS NULL;
