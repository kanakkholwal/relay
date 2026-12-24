-- Demo sources. Tokens are random per database, so no ingest URL is committed to the repo.
INSERT INTO sources (id, name, kind, token, created_at) VALUES
  ('src_stripe', 'Stripe', 'stripe', 'stp_' || lower(hex(randomblob(12))), unixepoch() * 1000),
  ('src_shopify', 'Shopify', 'shopify', 'shp_' || lower(hex(randomblob(12))), unixepoch() * 1000 + 1),
  ('src_github', 'GitHub', 'github', 'ghb_' || lower(hex(randomblob(12))), unixepoch() * 1000 + 2);
