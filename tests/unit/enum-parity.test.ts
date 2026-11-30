import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { AUDIT_ACTIONS, NOTIFICATION_TYPES } from "@/types/enums";

/**
 * Tập giá trị khai báo 2 nơi (Python ghi, giao diện hiển thị) — đổi 1 nơi quên nơi kia → đỏ (Gđ 12).
 * `audit-labels.test.ts` đã đối chiếu `admin_common.AuditAction`; tệp này thêm loại thông báo + hành động của lõi đăng ký.
 */
function pythonLiteral(path: string, name: string): string[] {
  const src = readFileSync(path, "utf8");
  const block = new RegExp(`${name}[^\\[]*Literal\\[([\\s\\S]*?)\\]`).exec(src)?.[1] ?? "";
  return [...block.matchAll(/"([a-z_.]+)"/g)].map((m) => m[1]);
}

describe("enum TS ≡ Python", () => {
  it("loại thông báo: GIỐNG HỆT 2 phía (notify từ chối loại lạ)", () => {
    const py = pythonLiteral("backend/app/services/notification_service.py", "type NotificationType =");
    expect(py).toContain("allocation.result");
    expect([...py].sort()).toEqual([...NOTIFICATION_TYPES].sort());
  });

  it("hành động của transaction đăng ký (đăng ký / đôn / ghi nguyện vọng) có trong danh sách TS", () => {
    const py = pythonLiteral("backend/app/services/enrollment_service.py", "action:");
    expect(py).toEqual(["enrollment.register", "enrollment.promote", "enrollment.allocate"]);
    for (const action of py) expect(AUDIT_ACTIONS as readonly string[]).toContain(action);
  });
});
