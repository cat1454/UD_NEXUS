import { pathToFileURL } from "node:url";

// GitHub gộp kết quả của các phần tử matrix vào một mục trong needs.
export function checkResults(gate, needs) {
  function expect(job, expected) {
    const result = needs[job]?.result;
    if (result !== expected) {
      throw new Error(`${job}: cần ${expected}, nhận ${result ?? "thiếu kết quả"}`);
    }
  }

  expect("scope", "success");
  const code = needs.scope.outputs?.code;
  if (code !== "true" && code !== "false") {
    throw new Error("Thiếu hoặc sai phạm vi thay đổi");
  }
  const matrixResult = code === "true" ? "success" : "skipped";
  if (gate === "build-test") {
    expect("quality-build", "success");
    expect("e2e", matrixResult);
    expect("drop-e2e", matrixResult);
  } else if (gate === "db-migrate") {
    expect("integration", matrixResult);
  } else {
    throw new Error(`Check không xác định: ${gate}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  checkResults(process.argv[2], JSON.parse(process.env.NEEDS));
}
