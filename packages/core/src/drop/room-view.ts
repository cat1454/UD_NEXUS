// Dữ liệu phòng trả cho người trong phòng (API-50, WS-02, WS-05). QT5: mọi payload được dựng ở đây
// bằng cách chọn từng trường cho phép, không chép bản ghi CSDL, nên không lọt họ tên, email, trường,
// userId hay registrationId.
import { z } from "zod";

import {
  DROP_MESSAGE_KINDS,
  DROP_ROOM_STATUSES,
  DROP_SYSTEM_LABEL,
  dropRoomClock,
  type DropMessageKind,
  type DropRoomTiming,
} from "./room";
import { DROP_FILTER_REASONS } from "./statement-filter";

const roomKindSchema = z.enum(["ONE_ON_ONE", "TEAM_CANDIDATE"]);
const sideSchema = z.enum(["SOLO", "TEAM", "CANDIDATE"]);

export const dropMessageSchema = z.object({
  messageId: z.uuid(),
  alias: z.string().meta({ description: `Bí danh; '${DROP_SYSTEM_LABEL}' với tin hệ thống.` }),
  kind: z.enum(DROP_MESSAGE_KINDS),
  text: z.string(),
  createdAt: z.iso.datetime(),
});
export type DropMessagePayload = z.output<typeof dropMessageSchema>;

const stateShape = {
  roomId: z.uuid(),
  kind: roomKindSchema,
  status: z.enum(DROP_ROOM_STATUSES),
  phaseEndsAt: z.iso.datetime(),
  serverTime: z.iso.datetime().meta({ description: "Giờ máy chủ lúc trả lời." }),
  me: z
    .object({ alias: z.string(), side: sideSchema, isDecider: z.boolean() })
    .meta({ description: "Bí danh và vai trò của chính người gọi." }),
  participants: z.array(z.object({ alias: z.string(), side: sideSchema, online: z.boolean() })),
  pinnedMessageIds: z.array(z.uuid()),
};

export const dropRoomDetailSchema = z.object({
  ...stateShape,
  teamIntro: z
    .string()
    .nullable()
    .meta({ description: "Giới thiệu đội, chỉ trả cho ứng viên; người khác nhận null." }),
  candidateStatement: z.string().nullable().meta({
    description:
      "Nhận định của bên kia: thành viên đội nhận của ứng viên, phòng 1-1 nhận của người kia; ứng viên nhận null.",
  }),
  messages: z.array(dropMessageSchema),
});
export type DropRoomDetail = z.output<typeof dropRoomDetailSchema>;

/** WS-02: thêm lý do lọc trên bản đăng ký của chính người nhận. */
export const dropRoomStateSchema = z.object({
  ...stateShape,
  filterReasons: z.array(z.enum(DROP_FILTER_REASONS)),
});
export type DropRoomState = z.output<typeof dropRoomStateSchema>;

export interface DropRoomMember {
  readonly id: string;
  readonly alias: string;
  readonly side: string;
  readonly isDecider: boolean;
  /** Nhận định trên bản đăng ký của người này; `null` với thành viên đội không tự đăng ký. */
  readonly statement: string | null;
  readonly filterReasons: readonly string[];
}

export interface DropRoomSnapshot extends DropRoomTiming {
  readonly id: string;
  readonly kind: string;
  readonly members: readonly DropRoomMember[];
  readonly pinnedMessageIds: readonly string[];
}

export interface DropRoomViewer {
  readonly snapshot: DropRoomSnapshot;
  /** participant id của người nhận. */
  readonly viewerId: string;
  readonly onlineIds: ReadonlySet<string>;
  readonly now: Date;
}

export interface DropMessageRow {
  readonly id: string;
  readonly kind: string;
  readonly body: string;
  readonly createdAt: Date;
  /** `null` với tin hệ thống. */
  readonly alias: string | null;
}

export function toDropMessagePayload(row: DropMessageRow): DropMessagePayload {
  return {
    messageId: row.id,
    alias: row.alias ?? DROP_SYSTEM_LABEL,
    kind: row.kind as DropMessageKind,
    text: row.body,
    createdAt: row.createdAt.toISOString(),
  };
}

function viewerOf({ snapshot, viewerId }: DropRoomViewer): DropRoomMember {
  const viewer = snapshot.members.find((member) => member.id === viewerId);
  if (viewer === undefined) throw new Error("Người nhận không thuộc phòng đang dựng dữ liệu.");
  return viewer;
}

function buildBase(input: DropRoomViewer) {
  const { snapshot, onlineIds, now } = input;
  const viewer = viewerOf(input);
  const clock = dropRoomClock(snapshot, now);
  return {
    roomId: snapshot.id,
    kind: roomKindSchema.parse(snapshot.kind),
    status: clock.status,
    phaseEndsAt: clock.phaseEndsAt.toISOString(),
    serverTime: now.toISOString(),
    me: { alias: viewer.alias, side: sideSchema.parse(viewer.side), isDecider: viewer.isDecider },
    // Sắp theo bí danh: thứ tự trong CSDL phản ánh thứ tự ghép, không nên lộ ra.
    participants: [...snapshot.members]
      .sort((a, b) => a.alias.localeCompare(b.alias, "vi"))
      .map((member) => ({
        alias: member.alias,
        side: sideSchema.parse(member.side),
        online: onlineIds.has(member.id),
      })),
    pinnedMessageIds: [...snapshot.pinnedMessageIds],
  };
}

export function buildDropRoomState(input: DropRoomViewer): DropRoomState {
  return {
    ...buildBase(input),
    filterReasons: viewerOf(input).filterReasons.filter((reason) =>
      (DROP_FILTER_REASONS as readonly string[]).includes(reason),
    ) as DropRoomState["filterReasons"],
  };
}

/**
 * Giới thiệu của bên kia (SC-14): ứng viên thấy giới thiệu đội (nhận định Trưởng nhóm đã đăng ký);
 * đội thấy nhận định của ứng viên; phòng 1-1 thấy nhận định của người kia.
 */
function peerStatements(input: DropRoomViewer) {
  const viewer = viewerOf(input);
  const statementOf = (side: string): string | null =>
    input.snapshot.members.find(
      (member) => member.id !== viewer.id && member.side === side && member.statement !== null,
    )?.statement ?? null;

  if (viewer.side === "CANDIDATE") {
    return { teamIntro: statementOf("TEAM"), candidateStatement: null };
  }
  return {
    teamIntro: null,
    candidateStatement: statementOf(viewer.side === "TEAM" ? "CANDIDATE" : "SOLO"),
  };
}

export function buildDropRoomDetail(
  input: DropRoomViewer,
  messages: readonly DropMessageRow[],
): DropRoomDetail {
  return {
    ...buildBase(input),
    ...peerStatements(input),
    messages: messages.map(toDropMessagePayload),
  };
}
