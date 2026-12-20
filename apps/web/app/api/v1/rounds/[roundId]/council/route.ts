import { apiRoute } from "@/lib/api/route";
import { readCouncilEndpoint, changeCouncilEndpoint } from "@/lib/judging/results-endpoints";
import { createCouncilReader, createCouncilWriter } from "@/lib/judging/council-handlers";
import { roundResultsDeps } from "@/lib/judging/results-handlers";
export const GET = apiRoute(readCouncilEndpoint, createCouncilReader(roundResultsDeps));
export const POST = apiRoute(changeCouncilEndpoint, createCouncilWriter(roundResultsDeps));
