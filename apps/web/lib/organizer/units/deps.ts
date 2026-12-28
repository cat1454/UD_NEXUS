import type { PrismaClient } from "@ud-nexus/db";
import { deleteS3Object, getS3ObjectBytes, putS3Object } from "@/lib/competitions/storage";
import { getPrisma } from "@/lib/db";

export interface OrganizerUnitDeps {
  prisma: () => PrismaClient;
  now: () => Date;
  putObject: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  deleteObject: (key: string) => Promise<void>;
  readObject: (key: string) => Promise<Uint8Array | null>;
}
export const organizerUnitDeps: OrganizerUnitDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  putObject: putS3Object,
  deleteObject: deleteS3Object,
  readObject: (key) => getS3ObjectBytes(key),
};
