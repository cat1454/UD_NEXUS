import { apiRoute } from "@/lib/api/route";
import { defaultOrganizerStudentVerificationDeps } from "@/lib/organizer/student-verification/deps";
import { verifyOrganizerStudentEndpoint } from "@/lib/organizer/student-verification/endpoints";
import { createVerifyOrganizerStudentHandler } from "@/lib/organizer/student-verification/handlers";

// API-106 (T-079)
export const PATCH = apiRoute(
  verifyOrganizerStudentEndpoint,
  createVerifyOrganizerStudentHandler(defaultOrganizerStudentVerificationDeps),
);
