-- Phase 6.0 H7 fixes after independent QA (Swarm): replaces two trigger functions from 20261225120000_history_protection
-- (that migration is applied and is not edited).
-- 1. A line could be moved from a final bill into a held one (the parent was read from NEW), then edited or deleted.
--    Now: a line never changes its document, and UPDATE/DELETE are judged by the line's existing (OLD) parent.
-- 2. Cancel details could be set on a FINAL document or rewritten after cancelling. Now: cancelledAt, cancelledById and
--    cancelReason change only together with the FINAL → CANCELLED step.

CREATE OR REPLACE FUNCTION yc_final_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_col text := TG_ARGV[1];
  parent_id uuid;
  p_status text;
  p_this_tx boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW)->>parent_col) IS DISTINCT FROM (to_jsonb(OLD)->>parent_col) THEN
    RAISE EXCEPTION 'YC_HISTORY: a % line cannot be moved to another document', TG_ARGV[0];
  END IF;
  parent_id := (to_jsonb(CASE WHEN TG_OP = 'INSERT' THEN NEW ELSE OLD END)->>parent_col)::uuid;
  EXECUTE format('SELECT to_jsonb(p)->>''status'', p.xmin = pg_current_xact_id()::xid FROM %I p WHERE p.id = $1', TG_ARGV[0])
    INTO p_status, p_this_tx USING parent_id;
  IF p_status = 'HELD' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF p_this_tx IS NOT TRUE THEN
      RAISE EXCEPTION 'YC_HISTORY: lines cannot be added to a final %', TG_ARGV[0];
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'YC_HISTORY: lines of a final % cannot be deleted', TG_ARGV[0];
  END IF;
  IF (to_jsonb(NEW) - 'returnedQty') IS DISTINCT FROM (to_jsonb(OLD) - 'returnedQty') THEN
    RAISE EXCEPTION 'YC_HISTORY: lines of a final % cannot be edited', TG_ARGV[0];
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION yc_final_header() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb := to_jsonb(OLD);
  n jsonb;
  allowed text[] := TG_ARGV;
  cancel_cols text[] := ARRAY['cancelledAt', 'cancelledById', 'cancelReason'];
BEGIN
  IF o->>'status' = 'HELD' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'YC_HISTORY: a final % cannot be deleted; cancel it or make a return instead', TG_TABLE_NAME;
  END IF;
  n := to_jsonb(NEW);
  IF (n->>'status') IS DISTINCT FROM (o->>'status') AND NOT (o->>'status' = 'FINAL' AND n->>'status' = 'CANCELLED') THEN
    RAISE EXCEPTION 'YC_HISTORY: % status can only change from FINAL to CANCELLED', TG_TABLE_NAME;
  END IF;
  -- cancel details are changeable only in the update that cancels
  IF NOT (o->>'status' = 'FINAL' AND n->>'status' = 'CANCELLED') THEN
    allowed := ARRAY(SELECT unnest(allowed) EXCEPT SELECT unnest(cancel_cols));
  END IF;
  IF (n - allowed - 'status') IS DISTINCT FROM (o - allowed - 'status') THEN
    RAISE EXCEPTION 'YC_HISTORY: a final % cannot be edited; cancel it or make a return instead', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
