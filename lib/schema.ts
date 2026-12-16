import { sql } from "@/lib/db"

/**
 * Idempotent schema. Every statement must be safe to run on every boot. The default score rules are seeded
 * once (only when the table is empty), so rules you edit or delete stay that way.
 */
export async function initializeSchema(): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`

  await sql`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS contacts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT NOT NULL,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      timezone TEXT,
      country TEXT NOT NULL DEFAULT '',
      tags TEXT[] NOT NULL DEFAULT '{}',
      fields JSONB NOT NULL DEFAULT '{}',
      score INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT 'subscriber',
      source TEXT NOT NULL DEFAULT 'manual',
      unsubscribed_at TIMESTAMPTZ,
      bounced_at TIMESTAMPTZ,
      last_contacted_at TIMESTAMPTZ,
      replied_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS contacts_email_key ON contacts (LOWER(email))`
  await sql`CREATE INDEX IF NOT EXISTS contacts_tags_idx ON contacts USING GIN (tags)`
  await sql`CREATE INDEX IF NOT EXISTS contacts_created_idx ON contacts (created_at DESC)`

  // The do-not-contact list. kind 'email' holds one address, 'domain' a whole company (example.com).
  await sql`
    CREATE TABLE IF NOT EXISTS suppressions (
      id SERIAL PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('email', 'domain')),
      value TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT 'manual',
      source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (kind, value)
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS mailboxes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      from_name TEXT NOT NULL DEFAULT '',
      from_email TEXT NOT NULL,
      reply_to TEXT,
      smtp_host TEXT NOT NULL,
      smtp_port INTEGER NOT NULL DEFAULT 587,
      smtp_user TEXT NOT NULL,
      smtp_pass_enc TEXT NOT NULL,
      imap_host TEXT,
      imap_port INTEGER NOT NULL DEFAULT 993,
      imap_user TEXT,
      imap_pass_enc TEXT,
      daily_limit INTEGER NOT NULL DEFAULT 50 CHECK (daily_limit BETWEEN 1 AND 2000),
      warmup BOOLEAN NOT NULL DEFAULT TRUE,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
      paused_reason TEXT,
      imap_uid_validity BIGINT,
      imap_last_uid BIGINT,
      imap_checked_at TIMESTAMPTZ,
      imap_error TEXT,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS mailboxes_from_key ON mailboxes (LOWER(from_email))`

  await sql`
    CREATE TABLE IF NOT EXISTS templates (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS sequences (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused')),
      graph JSONB NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
      settings JSONB NOT NULL DEFAULT '{}',
      mailbox_id UUID REFERENCES mailboxes(id) ON DELETE SET NULL,
      auto_tag TEXT,
      auto_per_day INTEGER NOT NULL DEFAULT 0,
      paused_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS enrollments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      sequence_id UUID NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
      contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'done', 'stopped', 'failed')),
      current_node TEXT,
      next_run_at TIMESTAMPTZ,
      data JSONB NOT NULL DEFAULT '{}',
      reason TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    )`
  // A person is in a sequence once at a time: they can be enrolled again only after being stopped or failing.
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS enrollments_once ON enrollments (sequence_id, LOWER(email)) WHERE state IN ('active', 'done')`
  await sql`CREATE INDEX IF NOT EXISTS enrollments_due ON enrollments (next_run_at) WHERE state = 'active'`
  await sql`CREATE INDEX IF NOT EXISTS enrollments_contact ON enrollments (contact_id)`

  await sql`
    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      direction TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ('out', 'in')),
      contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
      enrollment_id UUID REFERENCES enrollments(id) ON DELETE SET NULL,
      sequence_id UUID REFERENCES sequences(id) ON DELETE SET NULL,
      node_id TEXT,
      template_id UUID REFERENCES templates(id) ON DELETE SET NULL,
      mailbox_id UUID REFERENCES mailboxes(id) ON DELETE SET NULL,
      to_email TEXT NOT NULL,
      from_email TEXT,
      subject TEXT NOT NULL DEFAULT '',
      body_html TEXT,
      body_text TEXT,
      status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'received', 'auto_reply')),
      error TEXT,
      header_message_id TEXT,
      in_reply_to TEXT,
      intent TEXT,
      handled_at TIMESTAMPTZ,
      test BOOLEAN NOT NULL DEFAULT FALSE,
      sent_at TIMESTAMPTZ,
      open_count INTEGER NOT NULL DEFAULT 0,
      click_count INTEGER NOT NULL DEFAULT 0,
      first_open_at TIMESTAMPTZ,
      first_click_at TIMESTAMPTZ,
      replied_at TIMESTAMPTZ,
      bounced_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE INDEX IF NOT EXISTS messages_header_id ON messages (header_message_id)`
  await sql`CREATE INDEX IF NOT EXISTS messages_to ON messages (LOWER(to_email), created_at DESC)`
  await sql`CREATE INDEX IF NOT EXISTS messages_sequence ON messages (sequence_id, node_id) WHERE direction = 'out'`
  await sql`CREATE INDEX IF NOT EXISTS messages_mailbox_day ON messages (mailbox_id, sent_at) WHERE direction = 'out'`
  await sql`CREATE INDEX IF NOT EXISTS messages_inbox ON messages (created_at DESC) WHERE direction = 'in'`
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS messages_inbound_once ON messages (mailbox_id, header_message_id) WHERE direction = 'in'`

  await sql`
    CREATE TABLE IF NOT EXISTS message_links (
      message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL,
      url TEXT NOT NULL,
      PRIMARY KEY (message_id, idx)
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS events (
      id BIGSERIAL PRIMARY KEY,
      type TEXT NOT NULL,
      contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
      message_id UUID REFERENCES messages(id) ON DELETE CASCADE,
      url TEXT,
      machine BOOLEAN NOT NULL DEFAULT FALSE,
      ua TEXT,
      ip TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE INDEX IF NOT EXISTS events_contact ON events (contact_id, created_at DESC)`
  await sql`CREATE INDEX IF NOT EXISTS events_message ON events (message_id)`

  await sql`
    CREATE TABLE IF NOT EXISTS score_rules (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      event TEXT NOT NULL CHECK (event IN ('opened', 'clicked', 'replied', 'bounced', 'unsubscribed')),
      url_contains TEXT,
      points INTEGER NOT NULL DEFAULT 0,
      stage_to TEXT,
      once BOOLEAN NOT NULL DEFAULT FALSE,
      max_times INTEGER,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`
    CREATE TABLE IF NOT EXISTS score_log (
      id BIGSERIAL PRIMARY KEY,
      contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      rule_id INTEGER REFERENCES score_rules(id) ON DELETE SET NULL,
      points INTEGER NOT NULL,
      stage_to TEXT,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE INDEX IF NOT EXISTS score_log_contact ON score_log (contact_id, rule_id)`
  await sql`
    INSERT INTO score_rules (name, event, url_contains, points, stage_to, once, max_times)
    SELECT * FROM (VALUES
      ('Opened an email', 'opened', NULL::text, 2, NULL::text, FALSE, 5),
      ('Clicked a link', 'clicked', NULL, 5, NULL, FALSE, 5),
      ('Clicked a booking link', 'clicked', '/book', 10, 'lead', TRUE, NULL::int),
      ('Replied', 'replied', NULL, 15, 'marketing_qualified', TRUE, NULL),
      ('Email bounced', 'bounced', NULL, -10, NULL, TRUE, NULL),
      ('Unsubscribed', 'unsubscribed', NULL, -30, NULL, TRUE, NULL)
    ) AS d(name, event, url_contains, points, stage_to, once, max_times)
    WHERE NOT EXISTS (SELECT 1 FROM score_rules)`

  await sql`
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 1,
      reset_at BIGINT NOT NULL
    )`
}
