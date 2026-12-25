-- claim fences a delivery to one run: a run whose lease was reclaimed cannot overwrite a newer result.
ALTER TABLE deliveries ADD COLUMN claim TEXT;
-- What started the next attempt. Replay sets it; it resets to 'auto' once the attempt is made.
ALTER TABLE deliveries ADD COLUMN next_trigger TEXT NOT NULL DEFAULT 'auto'
  CHECK (next_trigger IN ('auto', 'probe', 'replay', 'bulk_replay'));
-- The sweeper looks for overdue work across every destination.
CREATE INDEX deliveries_sweep ON deliveries (state, next_attempt_at);
-- Partial, so it only costs a write while a delivery is claimed.
CREATE INDEX deliveries_claim ON deliveries (claim) WHERE claim IS NOT NULL;
