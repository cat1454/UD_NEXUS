import { defaultSubmissionFileDeps } from "@/lib/submissions/deps";
import {
  createDeleteSubmissionFileRoute,
  createDownloadSubmissionFileRoute,
} from "@/lib/submissions/file-handlers";

export const GET = createDownloadSubmissionFileRoute(defaultSubmissionFileDeps);
export const DELETE = createDeleteSubmissionFileRoute(defaultSubmissionFileDeps);
