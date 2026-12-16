import type { PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

import { getS3ObjectBytes } from "./storage";

export type RulesFileReader = (key: string) => Promise<Uint8Array | null>;

export interface CompetitionPortalDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly readRulesFile?: RulesFileReader;
}

export interface CompetitionDetailDeps extends CompetitionPortalDeps {
  readonly readRulesFile: RulesFileReader;
}

export const defaultCompetitionPortalDeps: CompetitionDetailDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  readRulesFile: (key) => getS3ObjectBytes(key),
};
