-- Times are unix milliseconds. Ids are ULIDs (sortable by creation time).

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('stripe', 'shopify', 'github', 'generic')),
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE destinations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  signing_secret TEXT NOT NULL,
  timeout_ms INTEGER NOT NULL DEFAULT 10000,
  max_concurrency INTEGER NOT NULL DEFAULT 5,
  retry_window_ms INTEGER NOT NULL DEFAULT 86400000,
  circuit TEXT NOT NULL DEFAULT 'closed' CHECK (circuit IN ('closed', 'open', 'half_open')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_opened_at INTEGER,
  next_probe_at INTEGER,
  disabled_at INTEGER,
  created_at INTEGER NOT NULL
);

-- event_types NULL means every event type from the source.
CREATE TABLE subscriptions (
  source_id TEXT NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  destination_id TEXT NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
  event_types TEXT,
  PRIMARY KEY (source_id, destination_id)
);

-- body_encoding is 'base64' only when the sender's bytes were not valid UTF-8.
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  received_at INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  dedupe_key TEXT,
  headers TEXT NOT NULL,
  body TEXT NOT NULL,
  body_encoding TEXT NOT NULL DEFAULT 'utf8',
  body_bytes INTEGER NOT NULL
);
-- NULL dedupe keys never collide in SQLite, so events without a sender id are all kept.
CREATE UNIQUE INDEX events_dedupe ON events (source_id, dedupe_key);
CREATE INDEX events_received ON events (received_at DESC);

CREATE TABLE deliveries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events (id),
  destination_id TEXT NOT NULL REFERENCES destinations (id),
  state TEXT NOT NULL CHECK (state IN ('pending', 'delivering', 'delivered', 'retrying', 'needs_attention')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  lease_until INTEGER,
  first_failed_at INTEGER,
  last_status INTEGER,
  last_error TEXT,
  delivered_at INTEGER,
  gave_up_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (event_id, destination_id)
);
CREATE INDEX deliveries_due ON deliveries (destination_id, state, next_attempt_at);
CREATE INDEX deliveries_event ON deliveries (event_id);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL REFERENCES deliveries (id),
  n INTEGER NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('auto', 'probe', 'replay', 'bulk_replay')),
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status INTEGER,
  latency_ms INTEGER,
  response_headers TEXT,
  response_body TEXT,
  error TEXT
);
CREATE INDEX attempts_delivery ON attempts (delivery_id, n);
