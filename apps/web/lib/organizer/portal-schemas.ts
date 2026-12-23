import {
  ORGANIZER_UNIT_TYPES,
  createOrganizerUnitSchema,
  updateOrganizerUnitSchema,
} from "@ud-nexus/core";
import "@ud-nexus/core/zod-locale";
import { z } from "zod";

export { createOrganizerUnitSchema, updateOrganizerUnitSchema };

export const organizerUnitTypeSchema = z.enum(ORGANIZER_UNIT_TYPES);
export type OrganizerUnitType = z.infer<typeof organizerUnitTypeSchema>;

export const organizerUnitStatusSchema = z.enum(["PENDING", "NEEDS_INFO", "APPROVED", "REJECTED"]);
export type OrganizerUnitStatus = z.infer<typeof organizerUnitStatusSchema>;

export const organizerMemberRoleSchema = z.enum(["LEAD", "COLLABORATOR"]);
export type OrganizerMemberRole = z.infer<typeof organizerMemberRoleSchema>;

export const inviteOrganizerMemberSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255, "Email không vượt quá 255 ký tự")
    .email("Email không hợp lệ"),
  role: organizerMemberRoleSchema,
});
export type InviteOrganizerMemberInput = z.infer<typeof inviteOrganizerMemberSchema>;

export const updateOrganizerMemberRoleSchema = z.strictObject({
  role: organizerMemberRoleSchema,
});
export type UpdateOrganizerMemberRoleInput = z.infer<typeof updateOrganizerMemberRoleSchema>;

export const invitationTokenSchema = z
  .string()
  .trim()
  .min(43, "Mã lời mời không hợp lệ")
  .max(256, "Mã lời mời không hợp lệ")
  .regex(/^[A-Za-z0-9_-]+$/, "Mã lời mời không hợp lệ");
