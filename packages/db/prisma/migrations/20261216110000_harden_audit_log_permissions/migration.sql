-- T-028 extends the unchanged UPDATE/DELETE migration shared with PR #285.
-- TRUNCATE does not fire row triggers, including TRUNCATE ... CASCADE.
CREATE TRIGGER audit_logs_no_truncate
    BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_log_mutation();

REVOKE ALL ON TABLE audit_logs FROM PUBLIC;
REVOKE ALL ON SEQUENCE audit_logs_id_seq FROM PUBLIC;
REVOKE ALL ON FUNCTION prevent_audit_log_mutation() FROM PUBLIC;

-- Named runtime roles are environment-specific. Apply scripts/audit-runtime-grants.sql
-- as the migration owner after provisioning a separate non-owner runtime role.
