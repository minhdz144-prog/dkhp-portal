import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/csv";
import { estimateTuition, formatVnd, formatVndPlain, parseVndInput, tuitionCsvRows, tuitionDueText, tuitionStatusLabel } from "@/lib/tuition";
import { isAllowedPayUrl } from "@/lib/payment/pay-url";
import { paymentCreateSchema, paymentSyncSchema } from "@/validations/payment";
import { myTuitionQuerySchema, tuitionAccountsQuerySchema, tuitionRefundSchema } from "@/validations/tuition";
import { semesterFormSchema, semesterInputSchema } from "@/validations/semester";

/* T14.01 — học phí tạm tính (Gđ 14, P1). Bộ ca dùng chung với Pydantic: backend/tests/fixtures/semester-tuition-vectors.json */

const VECTORS = JSON.parse(readFileSync("backend/tests/fixtures/semester-tuition-vectors.json", "utf8")) as {
  base: Record<string, unknown>;
  cases: { name: string; input: Record<string, unknown>; ok: boolean; out?: Record<string, unknown> }[];
};

describe("V1 formatVnd", () => {
  it.each([
    [0, "0 đ"],
    [1_250_000, "1.250.000 đ"],
    [600_000_000, "600.000.000 đ"],
    [-500_000, "-500.000 đ"],
  ])("%d → %s", (n, s) => expect(formatVnd(n)).toBe(s));

  it("số không có đơn vị (ô nhập của form)", () => expect(formatVndPlain(1_250_000)).toBe("1.250.000"));
});

describe("V2 estimateTuition", () => {
  it("TC × đơn giá, số nguyên", () => {
    expect(estimateTuition(18, 1_000_000)).toBe(18_000_000);
    expect(estimateTuition(0, 1_000_000)).toBe(0);
  });
  it("từ chối kết quả không an toàn", () => expect(() => estimateTuition(2 ** 40, 2 ** 20)).toThrow());
});

describe("V3b parseVndInput (ô chữ — KHÔNG type=number)", () => {
  it.each([
    ["1.250.000", 1_250_000],
    ["1 250 000", 1_250_000],
    [" 900000 ", 900_000],
    ["1 250 000", 1_250_000],
    ["0", 0],
  ])("%j → %d", (s, n) => expect(parseVndInput(s)).toEqual({ ok: true, value: n }));

  it("rỗng → null (chưa công bố)", () => {
    expect(parseVndInput("")).toEqual({ ok: true, value: null });
    expect(parseVndInput("   ")).toEqual({ ok: true, value: null });
  });

  it.each(["1,5", "abc", "1.2a", "-1000", "1e6", ".", "1.5", "1.25", "12.50.000", "1.250.00", "1..250"])("%j → lỗi", (s) => {
    const r = parseVndInput(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("Chỉ nhập số (vd. 1.250.000).");
  });
});

describe("V3 semesterInputSchema ≡ SemesterInput (bộ ca dùng chung)", () => {
  it.each(VECTORS.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const r = semesterInputSchema.safeParse({ ...VECTORS.base, ...c.input });
    expect(r.success).toBe(c.ok);
    if (r.success && c.out) {
      for (const [k, v] of Object.entries(c.out)) expect((r.data as Record<string, unknown>)[k]).toStrictEqual(v);
    }
  });
});

describe("semesterFormSchema — ô chữ của form", () => {
  const form = {
    academicYear: "2099-2100",
    term: 1 as const,
    name: "",
    startDate: "2099-09-01",
    endDate: "2100-01-20",
    minCredits: 10,
    maxCredits: 20,
    isCurrent: false,
  };

  it("\"1.250.000\" → 1250000, gửi ĐỦ 2 khóa", () => {
    const r = semesterFormSchema.safeParse({ ...form, tuitionPerCredit: "1.250.000", tuitionDueDate: "2027-03-15" });
    expect(r.success && r.data).toMatchObject({ tuitionPerCredit: 1_250_000, tuitionDueDate: "2027-03-15" });
    expect(semesterInputSchema.safeParse(r.success ? r.data : null).success).toBe(true); // đầu ra form = đầu vào action
  });

  it("bỏ trống → null (xóa đơn giá), không phải vắng khóa", () => {
    const r = semesterFormSchema.safeParse({ ...form, tuitionPerCredit: "", tuitionDueDate: "" });
    expect(r.success && r.data).toMatchObject({ tuitionPerCredit: null, tuitionDueDate: "" });
  });

  it("\"1,5\" → lỗi ngay ô đơn giá", () => {
    const r = semesterFormSchema.safeParse({ ...form, tuitionPerCredit: "1,5", tuitionDueDate: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ["tuitionPerCredit"], message: "Chỉ nhập số (vd. 1.250.000)." });
  });

  it("vượt trần → lỗi ô đơn giá", () => {
    const r = semesterFormSchema.safeParse({ ...form, tuitionPerCredit: "10.000.001", tuitionDueDate: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(["tuitionPerCredit"]);
  });

  it("hạn nộp không đơn giá → lỗi ô hạn nộp", () => {
    const r = semesterFormSchema.safeParse({ ...form, tuitionPerCredit: "", tuitionDueDate: "2027-03-15" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ["tuitionDueDate"], message: "Nhập đơn giá trước khi đặt hạn nộp học phí." });
  });
});

/* ---------------------------------------------------------------- T14.02 — công nợ (P2, chỉ đọc) */

describe("V4 nhãn trạng thái + hạn nộp + hàng CSV", () => {
  it("nhãn 3 trạng thái", () => {
    expect(tuitionStatusLabel("owing")).toBe("Còn nợ");
    expect(tuitionStatusLabel("settled")).toBe("Đã đủ");
    expect(tuitionStatusLabel("credit")).toBe("Thừa (chờ hoàn)");
  });

  it("hạn nộp theo NGÀY giờ VN, chỉ khi còn phải nộp", () => {
    const due = "2027-03-15T16:59:59.999Z"; // 23:59:59 ngày 15/03 giờ VN
    expect(tuitionDueText(due, "2027-03-05T01:00:00.000Z", 1)).toEqual({ tone: "normal", text: "Còn 10 ngày (hạn 15/03/2027)" });
    expect(tuitionDueText(due, "2027-03-15T02:00:00.000Z", 1)).toEqual({ tone: "warn", text: "Hạn cuối hôm nay (15/03/2027)" });
    expect(tuitionDueText(due, "2027-03-15T17:00:00.000Z", 1)).toEqual({ tone: "danger", text: "Quá hạn (hạn 15/03/2027)" });
    expect(tuitionDueText(due, "2027-03-16T00:00:00.000Z", 0)).toBeNull();
    expect(tuitionDueText(undefined, "2027-03-16T00:00:00.000Z", 1)).toBeNull();
  });

  it("CSV: tiêu đề + số thô (Excel cộng được) + chống công thức qua toCsv", () => {
    const rows = tuitionCsvRows([
      { studentCode: "2451010001", fullName: "=SUM(A1:A9)", cohort: 2024, majorCode: "7480103", credits: 8, due: 8_000_000, paid: 0, refunded: 0, balance: 8_000_000, status: "owing" },
    ]);
    expect(rows[0]).toEqual(["Mã SV", "Họ tên", "Khóa", "Mã ngành", "Tín chỉ", "Phải thu (đ)", "Đã thu (đ)", "Đã hoàn (đ)", "Còn phải nộp (đ)", "Trạng thái"]);
    expect(rows[1]).toEqual(["2451010001", "=SUM(A1:A9)", 2024, "7480103", 8, 8_000_000, 0, 0, 8_000_000, "Còn nợ"]);
    const csv = toCsv(rows);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain(",'=SUM(A1:A9),");
  });
});

describe("V5 truy vấn trang công nợ / phiếu báo", () => {
  it("giá trị lạ rơi về mặc định", () => {
    expect(tuitionAccountsQuerySchema.parse({ loc: "la", page: "-3", hk: "khong-phai-id", q: "  2451 " })).toEqual({ loc: "tat-ca", page: 1, hk: undefined, q: "2451" });
    expect(tuitionAccountsQuerySchema.parse({ loc: "con-no", page: "2", hk: "6af4b978edf4593a3674740d" })).toEqual({ loc: "con-no", page: 2, hk: "6af4b978edf4593a3674740d", q: "" });
    expect(myTuitionQuerySchema.parse({ hk: "x" })).toEqual({ hk: undefined });
  });
});

/* ---------------------------------------------------------------- T14.03 — V10 formatVnd ≡ format_vnd (Python) */

describe("V10 formatVnd ≡ format_vnd theo bộ ca dùng chung", () => {
  const MONEY = JSON.parse(readFileSync("backend/tests/fixtures/money-format-vectors.json", "utf8")) as { cases: { amount: number; text: string }[] };
  it.each(MONEY.cases.map((c) => [c.amount, c.text] as const))("%d → %s", (n, s) => expect(formatVnd(n)).toBe(s));
});

/* ---------------------------------------------------------------- T14.03 — V7 chỉ chuyển trang tới URL thanh toán cho phép */

describe("V7 isAllowedPayUrl", () => {
  it.each([
    ["https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_Amount=1&vnp_SecureHash=ab", true],
    ["/sinh-vien/hoc-phi/cong-gia-lap?ref=HP261129K3Q7ZB2MXA4D", true],
    ["https://evil.example/paymentv2/vpcpay.html?x=1", false],
    ["https://sandbox.vnpayment.vn.evil.example/paymentv2/vpcpay.html?x", false],
    ["https://sandbox.vnpayment.vn/khac?x=1", false],
    ["http://sandbox.vnpayment.vn/paymentv2/vpcpay.html?x=1", false],
    ["https://user@sandbox.vnpayment.vn/paymentv2/vpcpay.html?x", false],
    // Spike 30/11: thư cấp mã merchant mới ghi trang thanh toán ở sandbox.vnpaytest.vn
    ["https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html?vnp_Amount=1&vnp_SecureHash=ab", true],
    ["https://sandbox.vnpaytest.vn.evil.example/paymentv2/vpcpay.html?x", false],
    ["https://pay.vnpaytest.vn/paymentv2/vpcpay.html?x=1", false],
    ["http://sandbox.vnpaytest.vn/paymentv2/vpcpay.html?x=1", false],
    ["//evil.example/sinh-vien/hoc-phi/cong-gia-lap?ref=x", false],
    ["/sinh-vien/hoc-phi/cong-gia-lap//evil?ref=x", false],
    ["/\evil.example", false],
    ["javascript:alert(1)", false],
    ["", false],
  ])("%s → %s", (url, ok) => expect(isAllowedPayUrl(url)).toBe(ok));
});

describe("Zod thanh toán / hoàn tay", () => {
  it("mã lệnh HP + 6 số + 12 base32; chuỗi trả về ≤ 4 KB; không trường URL", () => {
    expect(paymentSyncSchema.safeParse({ txnRef: "HP261129K3Q7ZB2MXA4D", returnQuery: "vnp_TxnRef=x" }).success).toBe(true);
    expect(paymentSyncSchema.safeParse({ txnRef: "6af4b978edf4593a3674740d", returnQuery: null }).success).toBe(false);
    expect(paymentSyncSchema.safeParse({ txnRef: "HP261129K3Q7ZB2MXA4D", returnQuery: "a".repeat(4097) }).success).toBe(false);
    expect(paymentCreateSchema.safeParse({ semesterId: "6af4b978edf4593a3674740d", expectedAmount: 1.5 }).success).toBe(false);
    expect(paymentCreateSchema.safeParse({ semesterId: "6af4b978edf4593a3674740d", expectedAmount: "1000" }).success).toBe(false);
    expect(Object.keys(paymentCreateSchema.shape)).toEqual(["semesterId", "expectedAmount"]);
  });

  it("hoàn tay: số tiền 1..1 tỷ, ghi chú lọc như ghi chú hủy lớp", () => {
    const base = { studentId: "6af4b978edf4593a3674740d", semesterId: "6af4b978edf4593a3674740e", expectedAmount: 500_000, note: "Đã chuyển khoản" };
    expect(tuitionRefundSchema.safeParse(base).success).toBe(true);
    expect(tuitionRefundSchema.safeParse({ ...base, expectedAmount: 0 }).success).toBe(false);
    expect(tuitionRefundSchema.safeParse({ ...base, note: "hoàn‮đã" }).success).toBe(false);
    expect(tuitionRefundSchema.safeParse({ ...base, note: "x".repeat(201) }).success).toBe(false);
  });
});

describe("review L6 — CSV bị cắt thì báo ở cuối tệp", () => {
  it("truncated → thêm 1 dòng cảnh báo; không cắt → không thêm", () => {
    const row = { studentCode: "1", fullName: "A", cohort: 2024, majorCode: "x", credits: 1, due: 1, paid: 0, refunded: 0, balance: 1, status: "owing" as const };
    expect(tuitionCsvRows([row])).toHaveLength(2);
    const cut = tuitionCsvRows([row], true);
    expect(cut).toHaveLength(3);
    expect(String(cut[2]?.[0])).toContain("chỉ có 1 sinh viên đầu tiên");
  });
});
