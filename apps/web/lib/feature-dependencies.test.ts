import { posix } from "node:path";

import { describe, expect, it } from "vitest";

// Danh mục endpoint gộp mọi tính năng nên không tính là phụ thuộc giữa các tính năng.
const AGGREGATOR = "api/endpoints.ts";
const IMPORT_SOURCE = /from\s+"([^"]+)"/g;

function resolveLibPath(file: string, source: string): string | null {
  if (source.startsWith("@/lib/")) return source.slice("@/lib/".length);
  if (!source.startsWith(".")) return null;
  const path = posix.join(posix.dirname(file), source);
  return path.startsWith("..") ? null : path;
}

function buildFeatureGraph(sources: Readonly<Record<string, string>>): Map<string, Set<string>> {
  const files = Object.entries(sources)
    .map(([path, code]) => ({ file: path.replace(/^\.\//, ""), code }))
    .filter(({ file }) => file.includes("/") && !file.includes(".test.") && file !== AGGREGATOR);
  const features = new Set(files.map(({ file }) => file.split("/")[0] ?? ""));
  const graph = new Map([...features].map((name) => [name, new Set<string>()]));

  for (const { file, code } of files) {
    const from = file.split("/")[0] ?? "";
    for (const [, source = ""] of code.matchAll(IMPORT_SOURCE)) {
      const to = resolveLibPath(file, source)?.split("/")[0];
      if (to !== undefined && to !== from && features.has(to)) graph.get(from)?.add(to);
    }
  }
  return graph;
}

function findCycle(graph: ReadonlyMap<string, ReadonlySet<string>>): string[] | null {
  const done = new Set<string>();
  const visit = (name: string, trail: readonly string[]): string[] | null => {
    if (trail.includes(name)) return [...trail.slice(trail.indexOf(name)), name];
    if (done.has(name)) return null;
    for (const next of graph.get(name) ?? []) {
      const cycle = visit(next, [...trail, name]);
      if (cycle !== null) return cycle;
    }
    done.add(name);
    return null;
  };
  for (const name of graph.keys()) {
    const cycle = visit(name, []);
    if (cycle !== null) return cycle;
  }
  return null;
}

describe("phụ thuộc giữa các tính năng trong lib", () => {
  it("không tạo vòng", () => {
    const sources = import.meta.glob<string>("./**/*.{ts,tsx}", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    const graph = buildFeatureGraph(sources);

    expect(graph.size).toBeGreaterThan(20);
    expect(findCycle(graph)).toBeNull();
  });

  it("phát hiện vòng qua đường dẫn tuyệt đối lẫn tương đối", () => {
    const graph = buildFeatureGraph({
      "./teams/handlers.ts": 'import { a } from "@/lib/judging/lock";',
      "./judging/handlers.ts": 'import { b } from "../submissions/lock";',
      "./submissions/handlers.ts": 'import { c } from "@/lib/teams/lock";',
    });

    expect(findCycle(graph)).toEqual(["teams", "judging", "submissions", "teams"]);
  });
});
