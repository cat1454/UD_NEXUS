import { expect, test } from "@playwright/test";
import { expectNoWcagViolations } from "./axe";

const id = "11111111-1111-4111-8111-111111111111";
for (const action of ["APPROVE", "RETURN"]) {
  test("Trưởng BGK · " + action, async ({ page }, info) => {
    let sent: unknown;
    await page.route("**/api/v1/auth/session", (route) =>
      route.fulfill({ json: { csrfToken: "council-test" } }),
    );
    await page.route("**/api/v1/rounds/" + id + "/council", (route) => {
      if (route.request().method() === "POST") {
        sent = route.request().postDataJSON();
        return route.fulfill({
          json: { version: 4, state: action === "APPROVE" ? "APPROVED" : "RETURNED" },
        });
      }
      return route.fulfill({
        json: {
          version: 3,
          state: "PENDING_APPROVAL",
          final: false,
          scheduledAt: null,
          chairId: id,
          valid: false,
          reason: "Đã thử nghiệm thực tế",
          returnReason: null,
          candidates: [],
          history: [],
          rows: [
            {
              teamId: id,
              name: "Đội Sóng",
              rank: 2,
              score: 8.3,
              outcome: "ADVANCED",
              awardTitle: null,
              publicSummary: "Sản phẩm demo",
              councilComment: "Đủ điều kiện",
              tieBreakNote: null,
            },
          ],
        },
      });
    });
    await page.goto("/judge/rounds/" + id + "/council");
    await expect(page.getByText(/Đã thử nghiệm thực tế/)).toBeVisible();
    await expectNoWcagViolations(page, info);
    await page
      .getByRole("button", {
        name: action === "RETURN" ? "Trả lại Ban tổ chức" : "Xác nhận kết quả",
      })
      .click();
    const dialog = page.getByRole("dialog");
    if (action === "RETURN") {
      await dialog.getByLabel("Lý do trả lại").fill("Kiểm tra lại");
      await dialog.getByRole("button", { name: "Trả lại dự thảo" }).click();
    } else {
      await dialog.getByRole("button", { name: "Chốt kết quả" }).click();
    }
    await expect(
      page.getByText(action === "RETURN" ? /Đã trả lại/ : /Đã xác nhận kết quả/),
    ).toBeVisible();
    expect(sent).toEqual({
      version: 3,
      action,
      ...(action === "RETURN" ? { reason: "Kiểm tra lại" } : {}),
    });
  });
}
