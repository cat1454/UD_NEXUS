// Tệp mẫu chứng minh preset nextjs.json biên dịch được JSX với kiểu React và giữ chế độ strict.
import type { ReactNode } from "react";

export function Card({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

// @ts-expect-error strict (noImplicitAny): props thiếu kiểu
export function Untyped(props) {
  return <p>{props}</p>;
}

export const hasDom: boolean = typeof document !== "undefined";
