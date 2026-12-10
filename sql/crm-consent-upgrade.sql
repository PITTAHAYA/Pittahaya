-- ============================================================
-- Pittahaya CRM — Proof-of-consent upgrade (LOPDP / PIPEDA)
-- Run in Supabase → SQL Editor. Safe to re-run (if not exists).
-- Stores, per lead, the full proof that the person accepted the
-- Privacy Policy & Terms: when, which version, the exact text they
-- saw, where (form / chat / web call / voice agent), language, IP and
-- browser. Without these columns the site still saves the lead, but
-- logs [CONSENT-NOT-SAVED] and warns in the admin email.
-- ============================================================

alter table public.leads
  add column if not exists privacy_consent    boolean     default false,
  add column if not exists consent_at         timestamptz,
  add column if not exists consent_version    text,
  add column if not exists consent_text       text,
  add column if not exists consent_source     text,   -- form | chat | web_call | voice_agent
  add column if not exists consent_lang       text,   -- es | en
  add column if not exists consent_ip         text,
  add column if not exists consent_user_agent text;

create index if not exists leads_privacy_consent_idx on public.leads (privacy_consent);
