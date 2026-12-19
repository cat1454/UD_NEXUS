ALTER TABLE rounds ADD COLUMN closed_at TIMESTAMPTZ(6);

-- Existing CLOSED rounds have unknown closure times. Never infer them from the deadline.
CREATE FUNCTION record_round_closure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'CLOSED' THEN
    NEW.closed_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.closed_at := COALESCE(NEW.closed_at, clock_timestamp());
  ELSIF OLD.status <> 'CLOSED' THEN
    NEW.closed_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER track_round_closure BEFORE INSERT OR UPDATE OF status ON rounds
FOR EACH ROW EXECUTE FUNCTION record_round_closure();
