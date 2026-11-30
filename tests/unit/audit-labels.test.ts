import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { AUDIT_LABEL, TARGET_LABEL } from "@/lib/audit-labels";
import { AUDIT_ACTIONS } from "@/types/enums";

/** Danh sách hành động nhật ký phải khớp 2 phía (Python ghi, giao diện hiển thị) — đổi 1 nơi quên nơi kia → đỏ. */
function pythonAuditActions(): string[] {
  const src = readFileSync("backend/app/services/admin_common.py", "utf8");
  const block = /AuditAction = Literal\[([\s\S]*?)\]/.exec(src)?.[1] ?? "";
  return [...block.matchAll(/"([a-z_.]+)"/g)].map((m) => m[1]);
}

describe("nhãn nhật ký thao tác", () => {
  it("mọi hành động có nhãn tiếng Việt", () => {
    for (const action of AUDIT_ACTIONS) expect(AUDIT_LABEL[action], action).toBeTruthy();
  });

  it("hành động do backend Python ghi đều có trong danh sách TS", () => {
    const py = pythonAuditActions();
    expect(py).toContain("assistant.consent.grant");
    for (const action of py) expect(AUDIT_ACTIONS as readonly string[]).toContain(action);
  });

  it("đối tượng của Trợ lý AI + tài khoản có nhãn", () => {
    expect(TARGET_LABEL.AssistantConsent).toBe("Trợ lý AI");
    expect(TARGET_LABEL.Account).toBe("Tài khoản");
  });
});
