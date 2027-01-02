"use client";
// Tạo bản nháp đề tài bằng tên và tóm tắt (SC-43, API-135, R01, T-164).
import { RESEARCH_TEXT_MAX_LENGTH, RESEARCH_TITLE_MAX_LENGTH } from "@ud-nexus/core/research";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import { Button, TextField, UnsavedChangesGuard, useFocusInvalid } from "@/components/ui";
import { createResearchProject } from "@/lib/research/api-client";

import { LINK_CLASS, PANEL_CLASS, ProblemAlert, useAction } from "./parts";

const ignoreStale = () => undefined;

export function NewResearchView() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [isTried, setIsTried] = useState(false);
  const { pending, problem, run } = useAction(ignoreStale);
  const { formRef, focusInvalid } = useFocusInvalid();
  const requiredError = (value: string, message: string) =>
    isTried && value.trim() === "" ? message : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setIsTried(true);
    if (title.trim() === "" || summary.trim() === "") {
      focusInvalid();
      return;
    }
    const isCreated = await run(async () => {
      const { id } = await createResearchProject({ title: title.trim(), summary: summary.trim() });
      router.push(`/research/${id}`);
    });
    if (!isCreated) focusInvalid();
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-6">
      <header className="flex flex-col items-start gap-2">
        <Link href={{ pathname: "/research" }} className={LINK_CLASS}>
          <span aria-hidden="true">←&nbsp;</span>
          Danh sách đề tài
        </Link>
        <h1 className="text-2xl text-text">Tạo đề tài NCKH</h1>
        <p className="text-muted">
          Bạn là chủ nhiệm. Sau khi tạo, bạn điền thuyết minh (bản mô tả đề tài), chọn giảng viên
          hướng dẫn, đơn vị chủ trì và mời cộng sự.
        </p>
      </header>
      <form
        ref={formRef}
        noValidate
        onSubmit={(event) => void submit(event)}
        className={PANEL_CLASS}
      >
        <ProblemAlert problem={problem} />
        <TextField
          label="Tên đề tài"
          required
          maxLength={RESEARCH_TITLE_MAX_LENGTH}
          value={title}
          error={requiredError(title, "Nhập tên đề tài.") ?? problem?.fields.title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <ReasonField
          id="new-research-summary"
          label="Tóm tắt"
          placeholder="Vấn đề, giải pháp và ai được lợi"
          value={summary}
          maxLength={RESEARCH_TEXT_MAX_LENGTH}
          error={requiredError(summary, "Nhập tóm tắt đề tài.") ?? problem?.fields.summary ?? null}
          onChange={setSummary}
        />
        <Button type="submit" loading={pending} className="w-fit">
          Tạo bản nháp
        </Button>
      </form>
      <UnsavedChangesGuard when={title.trim() !== "" || summary.trim() !== ""} />
    </div>
  );
}
