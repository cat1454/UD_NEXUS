-- Run as the migration owner inside a transaction, with search_path set to the app
-- schema and SET LOCAL ud_nexus.audit_runtime_role = 'your_runtime_role'.
-- Fail closed for privileged/inherited access. This script never creates a login/password.
DO $$
DECLARE
    runtime_role text := current_setting('ud_nexus.audit_runtime_role');
    runtime_oid oid;
    audit_table regclass := 'audit_logs'::regclass;
    audit_sequence regclass := pg_get_serial_sequence('audit_logs', 'id')::regclass;
BEGIN
    SELECT oid INTO STRICT runtime_oid FROM pg_roles WHERE rolname = runtime_role;
    IF EXISTS (
        SELECT 1 FROM pg_roles r
        WHERE pg_has_role(runtime_oid, r.oid, 'MEMBER')
          AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
    ) OR EXISTS (
        SELECT 1 FROM pg_class c WHERE c.oid = audit_table
          AND pg_has_role(runtime_oid, c.relowner, 'MEMBER')
    ) OR has_schema_privilege(runtime_oid, current_schema(), 'CREATE') THEN
        RAISE EXCEPTION 'Audit runtime role must not own objects, create schema objects or inherit privileged roles';
    END IF;

    EXECUTE format('REVOKE ALL ON TABLE %s FROM %I', audit_table, runtime_role);
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM %I', audit_sequence, runtime_role);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', current_schema(), runtime_role);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE %s TO %I', audit_table, runtime_role);
    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO %I', audit_sequence, runtime_role);

    -- Reject grants inherited via PUBLIC/groups, including roles reachable with SET ROLE,
    -- and lingering column UPDATE grants. Fix the source grants, then rerun.
    IF EXISTS (
        SELECT 1 FROM pg_roles r
        WHERE (r.oid = runtime_oid OR pg_has_role(runtime_oid, r.oid, 'MEMBER'))
          AND (has_table_privilege(r.oid, audit_table, 'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR has_any_column_privilege(r.oid, audit_table, 'UPDATE,REFERENCES')
            OR has_sequence_privilege(r.oid, audit_sequence, 'UPDATE')
            OR has_schema_privilege(r.oid, current_schema(), 'CREATE'))
    ) THEN
        RAISE EXCEPTION 'Audit runtime role retains forbidden privileges through column or inherited grants';
    END IF;
END;
$$;
