-- API-97 needs to distinguish an undeclared COI from a submitted empty declaration.
-- Do not infer historical declaration timestamps from conflict rows or invitation acceptance.
ALTER TABLE invitations
    ADD COLUMN coi_declared_at TIMESTAMPTZ(6),
    ADD CONSTRAINT ck_invitations_coi_judge CHECK (
        coi_declared_at IS NULL OR kind = 'JUDGE'
    );
