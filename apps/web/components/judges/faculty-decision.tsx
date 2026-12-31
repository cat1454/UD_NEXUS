"use client";
// Rà soát xung đột lợi ích theo khoa của một cặp giám khảo và đội, đặt ngay trong ô ma trận (T-184).
import { useState } from "react";

import { SelectField } from "@/components/ui";
import { isClientApiError, reviewFaculty, type MatrixTeam } from "@/lib/judging/api-client";

export function FacultyDecision({
  team,
  competitionId,
  judgeId,
  onSuccess,
  onRetry,
}: {
  team: MatrixTeam;
  competitionId: string;
  judgeId: string;
  onSuccess: (message: string) => void;
  onRetry: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(data: FormData) {
    const reason = data.get("reason"),
      evidence = data.get("evidence");
    if (typeof reason !== "string" || typeof evidence !== "string") return;
    setBusy(true);
    setError("");
    try {
      await reviewFaculty(competitionId, judgeId, team.teamId, {
        status: data.get("status") === "CLEARED" ? "CLEARED" : "CONFLICT",
        reason: reason,
        evidence: evidence,
        reviewedMemberIds: team.judging.memberIds,
      });
      onSuccess("Đã lưu rà soát theo khoa.");
    } catch (err) {
      setError(
        isClientApiError(err) && err.errorCode === "CONFLICT"
          ? "Danh sách hoặc khai báo đã đổi. Tải lại và rà soát lại."
          : "Không lưu được rà soát. Kiểm tra quyền và dữ liệu.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary className="cursor-pointer">Rà soát theo khoa</summary>
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save(new FormData(e.currentTarget));
        }}
      >
        <p>Đối chiếu đủ {team.judging.memberIds.length} thành viên. Không ghi thông tin cá nhân.</p>
        <SelectField label="Kết luận" name="status" required defaultValue="">
          <option disabled value="">
            Chọn kết luận
          </option>
          <option value="CONFLICT">Có xung đột</option>
          <option value="CLEARED">Không xung đột</option>
        </SelectField>
        <label>
          Lý do
          <textarea name="reason" required maxLength={500} />
        </label>
        <label>
          Căn cứ
          <textarea name="evidence" required maxLength={500} />
        </label>
        <button type="submit" disabled={busy || !team.judging.memberIds.length}>
          Lưu rà soát
        </button>
        {error && (
          <div role="alert">
            {error}
            <button type="button" onClick={onRetry}>
              Tải lại
            </button>
          </div>
        )}
      </form>
    </details>
  );
}
