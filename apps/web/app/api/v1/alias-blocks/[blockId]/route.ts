import { apiRoute } from "@/lib/api/route";
import { aliasBlockDeps } from "@/lib/alias-blocks/deps";
import { deleteAliasBlockEndpoint } from "@/lib/alias-blocks/endpoints";
import { createDeleteAliasBlockHandler } from "@/lib/alias-blocks/handlers";

export const DELETE = apiRoute(
  deleteAliasBlockEndpoint,
  createDeleteAliasBlockHandler(aliasBlockDeps),
);
