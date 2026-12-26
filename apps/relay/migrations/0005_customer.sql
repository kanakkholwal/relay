-- Who an event is about (email or customer id), so an incident can say how many customers it touched.
ALTER TABLE events ADD COLUMN customer TEXT;
CREATE INDEX events_customer ON events (customer) WHERE customer IS NOT NULL;
