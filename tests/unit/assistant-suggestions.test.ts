import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { INTERNAL_LINK_SOURCE } from "@/lib/assistant/parse-answer";
import { SUGGESTIONS } from "@/lib/assistant/suggestions";

/** Hằng số dùng chung 2 phía phải KHỚP (đổi 1 nơi quên nơi kia → đỏ). */
describe("đối chiếu với backend Python", () => {
  it("4 câu gợi ý TĨNH đều có kịch bản AI giả (E2E, quay video)", () => {
    const py = readFileSync("backend/app/assistant/fake_scripts.py", "utf8");
    expect(SUGGESTIONS).toHaveLength(4);
    for (const s of SUGGESTIONS) expect(py, s).toContain(`"${s}"`);
  });

  it("allowlist liên kết nội bộ trùng từng ký tự với sanitize.py", () => {
    const py = readFileSync("backend/app/assistant/sanitize.py", "utf8");
    const block = /INTERNAL_LINK_SOURCE = \(([\s\S]*?)\n\)/.exec(py)?.[1] ?? "";
    const joined = [...block.matchAll(/r"([^"]*)"/g)].map((m) => m[1]).join("");
    expect(joined).toBe(INTERNAL_LINK_SOURCE);
  });
});
