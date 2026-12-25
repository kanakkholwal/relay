-- The playground's fake apps. Separate database on purpose: this plays Riya's app, not the relay.
CREATE TABLE receivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'ok' CHECK (mode IN ('ok', 'error', 'slow', 'timeout', 'flaky', 'down', 'gone')),
  flaky_percent INTEGER NOT NULL DEFAULT 50,
  updated_at INTEGER NOT NULL
);

CREATE TABLE received (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receiver_id TEXT NOT NULL REFERENCES receivers (id),
  received_at INTEGER NOT NULL,
  webhook_id TEXT,
  attempt INTEGER,
  mode TEXT NOT NULL,
  status INTEGER NOT NULL,
  headers TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX received_by_receiver ON received (receiver_id, received_at DESC);
CREATE INDEX received_webhook ON received (receiver_id, webhook_id);

INSERT INTO receivers (id, name, updated_at) VALUES ('orders', 'Orders app', 0), ('analytics', 'Analytics app', 0);
