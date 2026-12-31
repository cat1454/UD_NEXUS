import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ExpandableList } from "./expandable-list";

const render = (count: number) =>
  renderToStaticMarkup(
    <ExpandableList items={Array.from({ length: count }, (_, i) => i)} limit={3} noun="đồ án">
      {(item) => <li key={item}>Mục {item}</li>}
    </ExpandableList>,
  );

describe("ExpandableList", () => {
  it("hiện vài mục đầu và nút nêu số mục còn lại", () => {
    const html = render(5);
    expect(html.match(/<li>/g)).toHaveLength(3);
    expect(html).toContain("Xem thêm 2 đồ án");
    expect(html).toContain('aria-expanded="false"');
  });

  it("đủ chỗ thì không có nút", () => {
    expect(render(3)).not.toContain("<button");
  });
});
