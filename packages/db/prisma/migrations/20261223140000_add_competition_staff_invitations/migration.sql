-- T-438 (B10, N14): mời Ban Tổ Chức của từng cuộc thi, dùng chung bảng lời mời.
ALTER TABLE invitations DROP CONSTRAINT ck_invitations_target;
ALTER TABLE invitations ADD CONSTRAINT ck_invitations_target CHECK (
    (kind IN ('JUDGE', 'MENTOR') AND competition_id IS NOT NULL
        AND organizer_unit_id IS NULL AND member_role IS NULL)
    OR (kind = 'ORGANIZER_MEMBER' AND organizer_unit_id IS NOT NULL
        AND competition_id IS NULL AND member_role IS NOT NULL)
    OR (kind = 'COMPETITION_STAFF' AND competition_id IS NOT NULL
        AND organizer_unit_id IS NULL AND member_role IS NOT NULL)
);
