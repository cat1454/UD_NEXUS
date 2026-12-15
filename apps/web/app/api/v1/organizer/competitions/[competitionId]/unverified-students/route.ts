import { apiRoute } from "@/lib/api/route";
import { defaultOrganizerStudentVerificationDeps } from "@/lib/organizer/student-verification/deps";
import { listOrganizerUnverifiedStudentsEndpoint } from "@/lib/organizer/student-verification/endpoints";
import { createListOrganizerUnverifiedStudentsHandler } from "@/lib/organizer/student-verification/handlers";

// API-105 (T-079)
export const GET = apiRoute(
  listOrganizerUnverifiedStudentsEndpoint,
  createListOrganizerUnverifiedStudentsHandler(defaultOrganizerStudentVerificationDeps),
);
