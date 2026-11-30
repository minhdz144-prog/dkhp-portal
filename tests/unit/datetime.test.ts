import { describe, expect, it } from "vitest";
import { formatDateTimeVN, formatDateVN, parseDateTimeVN, parseDateVN, toDateInputVN, toDateTimeInputVN } from "@/lib/datetime";

describe("ngày giờ theo giờ Việt Nam (độc lập múi giờ máy chủ)", () => {
  it("08:00 giờ VN = 01:00 UTC", () => {
    expect(parseDateTimeVN("2026-11-16T08:00").toISOString()).toBe("2026-11-16T01:00:00.000Z");
  });

  it("đầu ngày / cuối ngày", () => {
    expect(parseDateVN("2026-11-16").toISOString()).toBe("2026-11-15T17:00:00.000Z");
    expect(parseDateVN("2026-11-16", true).toISOString()).toBe("2026-11-16T16:59:59.999Z");
  });

  it("chuyển đi chuyển lại không lệch (kể cả 00:30 giờ VN = hôm trước theo UTC)", () => {
    for (const v of ["2026-11-16T08:00", "2026-01-01T00:30", "2026-12-31T23:59"]) {
      expect(toDateTimeInputVN(parseDateTimeVN(v))).toBe(v);
    }
    expect(toDateInputVN(parseDateVN("2026-02-28"))).toBe("2026-02-28");
  });

  it("hiển thị", () => {
    const d = parseDateTimeVN("2026-11-16T08:05");
    expect(formatDateVN(d)).toBe("16/11/2026");
    expect(formatDateTimeVN(d)).toBe("08:05 16/11/2026");
  });
});
