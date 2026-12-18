ALTER TABLE "users"
  ADD COLUMN "identity_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "admin_rejected_version" INTEGER;

-- All identity writers share this rule, including updates that explicitly resend the same values.
CREATE FUNCTION bump_student_identity_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.university_id IS DISTINCT FROM OLD.university_id
     OR NEW.student_code IS DISTINCT FROM OLD.student_code THEN
    NEW.identity_version := OLD.identity_version + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_identity_version
  BEFORE UPDATE OF university_id, student_code ON users
  FOR EACH ROW EXECUTE FUNCTION bump_student_identity_version();
