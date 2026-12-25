// Gom dữ liệu cá nhân của một người cho tệp xuất (U04, QT12, T-045). Chỉ lấy nội dung do chính người đó tạo
// hoặc gắn với họ, không đưa danh tính hay tin nhắn của người khác. Ngoại lệ duy nhất là các ý đã ghim trên Thẻ
// tổng kết của họ, vốn chỉ kèm bí danh (QT11). Tin quá hạn lưu 90 ngày mà Worker chưa kịp dọn cũng bị bỏ (D15).
import type { PrismaClient } from "./generated/prisma/client";

export type PersonalDataExport = NonNullable<Awaited<ReturnType<typeof collectPersonalData>>>;

const EXPORT_FORMAT_VERSION = 1;
const TRANSACTION_TIMEOUT_MS = 60_000;

/** Trả `null` khi tài khoản không còn hoặc đã ẩn danh hóa. */
export async function collectPersonalData(db: PrismaClient, userId: string, now: Date) {
  // Một ảnh chụp nhất quán cho mọi phần của tệp.
  return db.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId, anonymizedAt: null },
        select: {
          email: true,
          schoolEmail: true,
          fullName: true,
          studentCode: true,
          university: { select: { code: true, name: true } },
          systemRole: true,
          verificationStatus: true,
          verifiedAt: true,
          bio: true,
          isReadyForTeam: true,
          thinkingAxesPublic: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (user === null) return null;

      const notPurged = { purgeAfter: { gt: now } };
      const consents = await tx.consentRecord.findMany({
        where: { userId },
        orderBy: { grantedAt: "asc" },
        select: { purpose: true, policyVersion: true, grantedAt: true, withdrawnAt: true },
      });
      const pblProjects = await tx.pblProject.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: {
          title: true,
          courseName: true,
          year: true,
          semester: true,
          summary: true,
          linkUrl: true,
          isPublic: true,
          createdAt: true,
        },
      });
      const memberships = await tx.teamMember.findMany({
        where: { userId },
        orderBy: { joinedAt: "asc" },
        select: {
          role: true,
          joinedAt: true,
          leftAt: true,
          team: {
            select: {
              name: true,
              competition: { select: { title: true } },
              submissions: {
                orderBy: { createdAt: "asc" },
                select: {
                  round: { select: { name: true } },
                  status: true,
                  submittedAt: true,
                  submittedVersionNo: true,
                  versions: {
                    orderBy: { versionNo: "asc" },
                    select: {
                      versionNo: true,
                      content: true,
                      createdAt: true,
                      createdById: true,
                    },
                  },
                  files: {
                    where: { uploadedById: userId },
                    orderBy: { createdAt: "asc" },
                    select: {
                      originalName: true,
                      mimeType: true,
                      sizeBytes: true,
                      createdAt: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
      const researchTopics = await tx.researchTopic.findMany({
        where: { advisorId: userId },
        orderBy: { createdAt: "asc" },
        select: { title: true, summary: true, status: true, createdAt: true },
      });
      const researchTopicApplications = await tx.researchTopicApplication.findMany({
        where: { applicantId: userId },
        orderBy: { createdAt: "asc" },
        select: {
          topic: { select: { title: true } },
          message: true,
          status: true,
          decisionReason: true,
          createdAt: true,
          decidedAt: true,
        },
      });
      const feedPosts = await tx.feedPost.findMany({
        where: { authorId: userId },
        orderBy: { createdAt: "asc" },
        select: { body: true, status: true, createdAt: true, updatedAt: true },
      });
      const feedComments = await tx.feedComment.findMany({
        where: { authorId: userId },
        orderBy: { createdAt: "asc" },
        select: { directionTag: true, body: true, status: true, createdAt: true },
      });
      const takeawayCards = await tx.takeawayCard.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: {
          prompt: true,
          ownStatement: true,
          pinnedPoints: true,
          isPublic: true,
          createdAt: true,
        },
      });
      const dropRoomMessages = await tx.dropMessage.findMany({
        where: { participant: { userId }, ...notPurged },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { roomId: true, body: true, createdAt: true },
      });
      const savedConnectionMessages = await tx.savedConnectionMessage.findMany({
        where: { participant: { userId }, ...notPurged },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { connectionId: true, body: true, createdAt: true },
      });
      const feedConnectionMessages = await tx.feedConnectionMessage.findMany({
        where: { senderId: userId, ...notPurged },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { connectionId: true, body: true, createdAt: true },
      });

      return {
        formatVersion: EXPORT_FORMAT_VERSION,
        exportedAt: now,
        profile: user,
        consents,
        pblProjects,
        researchTopics,
        researchTopicApplications: researchTopicApplications.map(({ topic, ...application }) => ({
          topic: topic.title,
          ...application,
        })),
        teams: memberships.map(({ team, ...membership }) => ({
          name: team.name,
          competition: team.competition.title,
          ...membership,
          submissions: team.submissions
            .map(({ round, versions, files, submittedVersionNo, ...submission }) => {
              const at = submission.submittedAt;
              const wasMemberAtSubmit =
                at !== null &&
                membership.joinedAt <= at &&
                (membership.leftAt === null || membership.leftAt >= at);
              return {
                round: round.name,
                ...submission,
                // Bản do chính người này lưu, cùng bản đội đã nộp chính thức khi họ còn trong đội.
                versions: versions
                  .filter(
                    (version) =>
                      version.createdById === userId ||
                      (wasMemberAtSubmit && version.versionNo === submittedVersionNo),
                  )
                  .map(({ versionNo, content, createdAt, createdById }) => ({
                    versionNo,
                    isSubmitted: versionNo === submittedVersionNo,
                    savedByMe: createdById === userId,
                    createdAt,
                    content,
                  })),
                uploadedFiles: files.map((file) => ({
                  ...file,
                  sizeBytes: Number(file.sizeBytes),
                })),
                wasMemberAtSubmit,
              };
            })
            // Bài lập sau khi đã rời đội và không có phần nào của mình thì không thuộc lịch sử của họ.
            .filter(
              ({ versions, uploadedFiles, wasMemberAtSubmit }) =>
                membership.leftAt === null ||
                wasMemberAtSubmit ||
                versions.length > 0 ||
                uploadedFiles.length > 0,
            )
            .map(({ wasMemberAtSubmit: _, ...submission }) => submission),
        })),
        feedPosts,
        feedComments,
        takeawayCards,
        messages: { dropRoomMessages, savedConnectionMessages, feedConnectionMessages },
      };
    },
    { isolationLevel: "RepeatableRead", timeout: TRANSACTION_TIMEOUT_MS },
  );
}
