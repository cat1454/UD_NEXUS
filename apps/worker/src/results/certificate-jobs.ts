// Chứng nhận thành tích (N10, QT10, T-118): sự kiện Outbox ghi lúc công bố tạo ảnh PNG trên kho đối tượng,
// API-41 trả ảnh cho thành viên đội. Quét bù khi khởi động lo kết quả công bố trước khi có tính năng này
// và lượt kết xuất đã hỏng hẳn (ví dụ kho tệp cấu hình sai).
import { buildCertificateEvent, CERTIFICATE_RENDER } from "@ud-nexus/core";
import { enqueueEvent, type PrismaClient } from "@ud-nexus/db";
import type { ObjectStorage } from "@ud-nexus/object-storage";

import type { Consumer } from "../outbox/poll";
import type { StartupSweep } from "../startup-sweep";
import { renderCertificatePng } from "./certificate-image";

const SWEEP_BATCH_SIZE = 200;
const AWARDED_WITHOUT_CERTIFICATE = {
  status: "PUBLISHED",
  outcome: "AWARDED",
  certificateKey: null,
} as const;

export interface CertificateDeps {
  readonly prisma: () => PrismaClient;
  readonly storage: () => ObjectStorage;
}

export function createCertificateJobs(deps: CertificateDeps) {
  /** Khóa tệp cố định theo kết quả, và chỉ ghi vào CSDL sau khi tải lên xong nên chạy lại vẫn an toàn. */
  const renderCertificate: Consumer = async ({ aggregateId: resultId }) => {
    const db = deps.prisma();
    const result = await db.competitionResult.findFirst({
      where: { id: resultId, ...AWARDED_WITHOUT_CERTIFICATE },
      select: {
        awardTitle: true,
        publishedAt: true,
        competition: { select: { title: true, organizerUnit: { select: { name: true } } } },
        team: {
          select: {
            name: true,
            members: {
              select: {
                joinedAt: true,
                leftAt: true,
                university: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (result === null || result.awardTitle === null || result.publishedAt === null) return;

    const { competition, team, publishedAt } = result;
    // Đội hình tại thời điểm công bố, giống người nhận thông báo; rời đội sau đó không đổi chứng nhận.
    const universities = team.members
      .filter((m) => m.joinedAt <= publishedAt && (m.leftAt === null || m.leftAt > publishedAt))
      .map(({ university }) => university.name);
    const png = renderCertificatePng({
      teamName: team.name,
      awardTitle: result.awardTitle,
      competitionTitle: competition.title,
      organizerName: competition.organizerUnit.name,
      universities: [...new Set(universities)].sort((a, b) => a.localeCompare(b, "vi")),
      publishedAt,
    });
    const certificateKey = `certificates/${resultId}.png`;
    await deps.storage().put(certificateKey, png, "image/png");
    await db.competitionResult.updateMany({
      where: { id: resultId, ...AWARDED_WITHOUT_CERTIFICATE },
      data: { certificateKey },
    });
  };

  const startupSweep: StartupSweep = {
    name: "certificate-backfill",
    run: async () => {
      const db = deps.prisma();
      const missing = await db.competitionResult.findMany({
        where: AWARDED_WITHOUT_CERTIFICATE,
        orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
        take: SWEEP_BATCH_SIZE,
        select: { id: true },
      });
      const events = missing.map(({ id }) => buildCertificateEvent(id));
      for (const event of events) await db.$transaction((tx) => enqueueEvent(tx, event));
      await db.outboxEvent.updateMany({
        where: {
          idempotencyKey: { in: events.map(({ idempotencyKey }) => idempotencyKey) },
          status: "FAILED",
        },
        data: { status: "PENDING", attempts: 0, lastError: null },
      });
      return events.length;
    },
  };

  const outboxHandlers = new Map<string, Consumer>([[CERTIFICATE_RENDER, renderCertificate]]);
  return { outboxHandlers, startupSweep };
}
