import { defaultSubmissionFileDeps } from "@/lib/submissions/deps";
import { createUploadSubmissionFileRoute } from "@/lib/submissions/file-handlers";

export const POST = createUploadSubmissionFileRoute(defaultSubmissionFileDeps);
