-- OpenPO v2 Operational Hardening Migration (Pass 9)
-- Adds Stripe webhook replay deduplication and out-of-order event monotonicity guard.

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id         TEXT PRIMARY KEY,
  event_type       TEXT NOT NULL,
  event_created_at TIMESTAMPTZ NOT NULL,
  processed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS stripe_last_event_at TIMESTAMPTZ;
