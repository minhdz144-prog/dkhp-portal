import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CANCEL_REASONS } from "@/lib/class-cancel/reasons";
import { classCancelInputSchema } from "@/validations/class-cancel";
import { classSectionListQuerySchema } from "@/validations/class-section";

/** U4 — 2 phía khai báo cùng 1 thứ (lý do hủy lớp, kiểm tra ghi chú): đổi 1 nơi quên nơi kia → đỏ. */

type Vector = { name: string; input: Record<string, unknown>; ok: boolean; out?: Record<string, unknown> };
const VECTORS = JSON.parse(readFileSync("backend/tests/fixtures/class-cancel-note-vectors.json", "utf8")) as {
  base: Record<string, unknown>;
  cases: Vector[];
};

function pythonReasonLabels(): Record<string, string> {
  const src = readFileSync("backend/app/services/class_cancel_common.py", "utf8");
  const block = /REASON_LABEL: dict\[str, str\] = \{([\s\S]*?)\}/.exec(src)?.[1] ?? "";
  return Object.fromEntries([...block.matchAll(/"([a-z_]+)":\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
}

describe("lý do hủy lớp TS ≡ Python", () => {
  it("cùng mã, cùng nhãn, cùng thứ tự hiển thị", () => {
    const py = pythonReasonLabels();
    expect(Object.keys(py)).toEqual(CANCEL_REASONS.map((r) => r.value));
    for (const r of CANCEL_REASONS) expect(py[r.value], r.value).toBe(r.label);
  });
});

describe("classCancelInputSchema ≡ ClassCancelInput (bộ ca dùng chung với pytest)", () => {
  it("bộ ca có đủ các ký tự ẩn của red team", () => {
    expect(VECTORS.cases.length).toBeGreaterThanOrEqual(20);
  });

  it.each(VECTORS.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const res = classCancelInputSchema.safeParse({ ...VECTORS.base, ...c.input });
    expect(res.success).toBe(c.ok);
    if (res.success) for (const [k, v] of Object.entries(c.out ?? {})) expect(res.data[k as keyof typeof res.data]).toEqual(v);
  });
});

describe("bộ lọc danh sách lớp (loc)", () => {
  it("dưới tối thiểu / đã hủy; giá trị lạ → bỏ qua (không lỗi trang)", () => {
    expect(classSectionListQuerySchema.parse({ loc: "duoi-toi-thieu" }).loc).toBe("duoi-toi-thieu");
    expect(classSectionListQuerySchema.parse({ loc: "da-huy" }).loc).toBe("da-huy");
    expect(classSectionListQuerySchema.parse({ loc: "xoa-het" }).loc).toBeUndefined();
    expect(classSectionListQuerySchema.parse({}).loc).toBeUndefined();
  });
});
