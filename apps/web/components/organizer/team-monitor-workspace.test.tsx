import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TeamMonitorWorkspace } from "./team-monitor-workspace";

describe("team monitor workspace", () => {
  it("renders an announced loading state while API data is pending", () => {
    const markup = renderToStaticMarkup(
      <TeamMonitorWorkspace competitionId="0194b4d2-8a4f-7b20-9a10-000000000101" />,
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain("Đang tải danh sách đội");
  });
});
