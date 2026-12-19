import { apiRoute } from "@/lib/api/route";
import { aliasBlockDeps } from "@/lib/alias-blocks/deps";
import { createAliasBlockEndpoint, listAliasBlocksEndpoint } from "@/lib/alias-blocks/endpoints";
import { createAliasBlockHandler, createListAliasBlocksHandler } from "@/lib/alias-blocks/handlers";

export const GET = apiRoute(listAliasBlocksEndpoint, createListAliasBlocksHandler(aliasBlockDeps));
export const POST = apiRoute(createAliasBlockEndpoint, createAliasBlockHandler(aliasBlockDeps));
