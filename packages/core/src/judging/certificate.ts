/** Loại sự kiện Outbox (N10, T-118); `aggregateId` là id kết quả đạt giải, payload rỗng. */
export const CERTIFICATE_RENDER = "CERTIFICATE_RENDER";

/** Mỗi kết quả đúng một sự kiện: công bố chạy lại hay quét bù đều không kết xuất trùng. */
export function buildCertificateEvent(resultId: string) {
  return {
    aggregateType: "COMPETITION_RESULT",
    aggregateId: resultId,
    eventType: CERTIFICATE_RENDER,
    payload: {},
    idempotencyKey: `certificate:${resultId}`,
  };
}
