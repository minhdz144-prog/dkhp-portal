import { describe, expect, it } from "vitest";
import {
  buildBestScores,
  checkCancelAllowed,
  checkCancelWindow,
  checkCapacity,
  checkCreditLimit,
  checkDuplicateCourse,
  checkPrerequisites,
  checkScheduleConflict,
  creditStatus,
  evaluateRegistration,
  formatWeeks,
  pickOpenPeriod,
  seatsLeft,
  slotsConflict,
  type EnrolledSection,
  type PeriodInfo,
  type RegistrationContext,
  type SectionInfo,
  type Slot,
  type StudentInfo,
} from "@/server/rules";

// ---------- dữ liệu mẫu ----------
const at = (iso: string) => new Date(`${iso}+07:00`); // giờ Việt Nam
const allWeeks = Array.from({ length: 15 }, (_, i) => i + 1);
const slot = (dayOfWeek: number, startPeriod: number, endPeriod: number, weeks = allWeeks): Slot => ({
  dayOfWeek,
  startPeriod,
  endPeriod,
  weeks,
});

const student: StudentInfo = { id: "sv1", cohort: 2023, majorId: "ktpm", status: "dang-hoc" };
const period = (over: Partial<PeriodInfo> = {}): PeriodInfo => ({
  id: "p1",
  name: "Đợt 1",
  openAt: at("2026-11-16T08:00:00"),
  closeAt: at("2026-11-20T17:00:00"),
  cancelDeadline: null,
  targetCohorts: [],
  targetMajorIds: [],
  ...over,
});

// ---------- LUẬT 1 ----------
describe("Luật 1 — thời gian mở đợt & đối tượng", () => {
  it("hợp lệ: trong khoảng [openAt, closeAt)", () => {
    const r = pickOpenPeriod([period()], student, at("2026-11-17T10:00:00"));
    expect(r.ok && r.period.id).toBe("p1");
  });

  it("biên: đúng thời điểm mở → được đăng ký", () => {
    expect(pickOpenPeriod([period()], student, at("2026-11-16T08:00:00")).ok).toBe(true);
  });

  it("biên: đúng thời điểm đóng → đã đóng", () => {
    const r = pickOpenPeriod([period()], student, at("2026-11-20T17:00:00"));
    expect(!r.ok && r.code).toBe("PERIOD_CLOSED");
  });

  it("vi phạm: trước giờ mở → báo giờ mở theo giờ Việt Nam", () => {
    const r = pickOpenPeriod([period()], student, at("2026-11-16T07:59:59"));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("PERIOD_NOT_OPEN");
      expect(r.message).toContain("08:00 16/11/2026");
    }
  });

  it("vi phạm: học kỳ chưa có đợt nào", () => {
    const r = pickOpenPeriod([], student, at("2026-11-17T10:00:00"));
    expect(!r.ok && r.code).toBe("PERIOD_NOT_FOUND");
  });

  it("vi phạm: không thuộc khóa được phép", () => {
    const r = pickOpenPeriod([period({ targetCohorts: [2024, 2025] })], student, at("2026-11-17T10:00:00"));
    expect(!r.ok && r.code).toBe("NOT_ELIGIBLE");
  });

  it("vi phạm: không thuộc ngành được phép", () => {
    const r = pickOpenPeriod([period({ targetMajorIds: ["cntt"] })], student, at("2026-11-17T10:00:00"));
    expect(!r.ok && r.code).toBe("NOT_ELIGIBLE");
  });

  it("vi phạm: sinh viên bảo lưu không được đăng ký dù đợt đang mở", () => {
    const r = pickOpenPeriod([period()], { ...student, status: "bao-luu" }, at("2026-11-17T10:00:00"));
    expect(!r.ok && r.code).toBe("NOT_ELIGIBLE");
  });

  it("biên: nhiều đợt — chọn đúng đợt dành cho khóa của mình", () => {
    const periods = [
      period({ id: "k24", targetCohorts: [2024] }),
      period({ id: "k23", targetCohorts: [2023] }),
    ];
    const r = pickOpenPeriod(periods, student, at("2026-11-17T10:00:00"));
    expect(r.ok && r.period.id).toBe("k23");
  });

  it("biên: đợt 1 đã đóng, đợt 2 sắp mở → báo giờ mở đợt 2 (không báo 'đã kết thúc')", () => {
    const periods = [
      period({ id: "d1" }),
      period({ id: "d2", name: "Đợt 2", openAt: at("2026-11-25T08:00:00"), closeAt: at("2026-11-27T17:00:00") }),
    ];
    const r = pickOpenPeriod(periods, student, at("2026-11-22T10:00:00"));
    expect(!r.ok && r.code).toBe("PERIOD_NOT_OPEN");
    expect(!r.ok && r.message).toContain("Đợt 2");
  });

  it("hủy: trước hạn → được; đúng hạn → hết hạn; mặc định hạn = closeAt", () => {
    const p = period({ cancelDeadline: at("2026-11-18T17:00:00") });
    expect(checkCancelWindow(p, at("2026-11-18T16:59:00")).ok).toBe(true);
    const late = checkCancelWindow(p, at("2026-11-18T17:00:00"));
    expect(!late.ok && late.code).toBe("CANCEL_DEADLINE_PASSED");
    expect(checkCancelWindow(period(), at("2026-11-20T16:59:00")).ok).toBe(true);
    expect(checkCancelWindow(period(), at("2026-11-20T17:00:00")).ok).toBe(false);
  });

  it("hủy nhiều đợt: đợt 1 hết hạn hủy nhưng đợt 2 đang mở → được hủy", () => {
    const periods = [
      period({ id: "d1", cancelDeadline: at("2026-11-18T17:00:00") }),
      period({ id: "d2", openAt: at("2026-11-21T08:00:00"), closeAt: at("2026-11-23T17:00:00") }),
    ];
    expect(checkCancelAllowed(periods, student, at("2026-11-22T09:00:00")).ok).toBe(true);
    const r = checkCancelAllowed(periods, student, at("2026-11-19T09:00:00"));
    expect(!r.ok && r.code).toBe("CANCEL_DEADLINE_PASSED");
  });

  it("hủy: không có đợt nào cho đối tượng → PERIOD_NOT_FOUND", () => {
    const r = checkCancelAllowed([period({ targetCohorts: [2025] })], student, at("2026-11-17T09:00:00"));
    expect(!r.ok && r.code).toBe("PERIOD_NOT_FOUND");
  });
});

// ---------- LUẬT 2 ----------
describe("Luật 2 — học phần tiên quyết", () => {
  const req = [{ courseId: "c1", code: "IT1101", name: "Nhập môn lập trình", minScore: 4 }];

  it("hợp lệ: không có tiên quyết", () => {
    expect(checkPrerequisites([], new Map()).ok).toBe(true);
  });

  it("hợp lệ: đã đạt", () => {
    expect(checkPrerequisites(req, new Map([["c1", 7.5]])).ok).toBe(true);
  });

  it("biên: điểm đúng bằng ngưỡng → đạt", () => {
    expect(checkPrerequisites(req, new Map([["c1", 4]])).ok).toBe(true);
  });

  it("vi phạm: điểm dưới ngưỡng 0,1", () => {
    const r = checkPrerequisites(req, new Map([["c1", 3.9]]));
    expect(!r.ok && r.code).toBe("PREREQUISITE_NOT_MET");
    expect(!r.ok && r.message).toContain("điểm 3.9");
  });

  it("vi phạm: chưa có điểm (chưa học hoặc đang học)", () => {
    const r = checkPrerequisites(req, new Map());
    expect(!r.ok && r.message).toContain("IT1101");
    expect(!r.ok && r.message).toContain("chưa có điểm");
  });

  it("vi phạm: liệt kê ĐỦ mọi tiên quyết còn thiếu", () => {
    const two = [...req, { courseId: "c2", code: "IT1102", name: "CTDL", minScore: 5 }];
    const r = checkPrerequisites(two, new Map([["c2", 4.5]]));
    expect(!r.ok && r.message).toMatch(/IT1101.*IT1102/);
  });

  it("học lại: lấy điểm CAO NHẤT, bỏ qua lần chưa có điểm", () => {
    const best = buildBestScores([
      { courseId: "c1", finalScore: 3 },
      { courseId: "c1", finalScore: 6 },
      { courseId: "c1", finalScore: null },
      { courseId: "c2", finalScore: undefined },
    ]);
    expect(best.get("c1")).toBe(6);
    expect(best.has("c2")).toBe(false);
  });
});

// ---------- LUẬT 3 ----------
describe("Luật 3 — trùng lịch (thứ, tiết, tuần)", () => {
  const enrolled = [{ code: "IT2101-01", courseName: "Cơ sở dữ liệu", schedule: [slot(2, 1, 3)] }];
  const target = (s: Slot[]) => ({ code: "IT2202-01", courseName: "Mạng máy tính", schedule: s });

  it("hợp lệ: khác thứ", () => {
    expect(checkScheduleConflict(target([slot(3, 1, 3)]), enrolled).ok).toBe(true);
  });

  it("hợp lệ: cùng thứ, tiết nối tiếp (1–3 và 4–6)", () => {
    expect(checkScheduleConflict(target([slot(2, 4, 6)]), enrolled).ok).toBe(true);
  });

  it("biên: chạm đúng 1 tiết (1–3 và 3–5) → trùng", () => {
    expect(checkScheduleConflict(target([slot(2, 3, 5)]), enrolled).ok).toBe(false);
  });

  it("biên: lớp này nằm trọn trong lớp kia (tiết 2–2 trong 1–3) → trùng", () => {
    expect(slotsConflict(slot(2, 2, 2), slot(2, 1, 3))).toBe(true);
  });

  it("hợp lệ: cùng khung giờ nhưng học cách tuần (lẻ / chẵn)", () => {
    const odd = slot(2, 1, 3, [1, 3, 5, 7, 9, 11, 13, 15]);
    const even = slot(2, 1, 3, [2, 4, 6, 8, 10, 12, 14]);
    expect(slotsConflict(odd, even)).toBe(false);
  });

  it("vi phạm: cách tuần nhưng có 1 tuần chung → trùng, báo đúng tuần", () => {
    const r = checkScheduleConflict(target([slot(2, 2, 4, [8, 9])]), [
      { code: "IT2101-01", courseName: "Cơ sở dữ liệu", schedule: [slot(2, 1, 3, [1, 2, 3, 9])] },
    ]);
    expect(!r.ok && r.code).toBe("SCHEDULE_CONFLICT");
    expect(!r.ok && r.message).toBe(
      "Trùng lịch với lớp IT2101-01 (Cơ sở dữ liệu): Thứ 2, tiết 2–3, tuần 9.",
    );
  });

  it("vi phạm: lớp nhiều buổi — buổi thứ 2 mới trùng", () => {
    const r = checkScheduleConflict(target([slot(4, 7, 9), slot(2, 1, 2)]), enrolled);
    expect(!r.ok && r.message).toContain("Thứ 2");
  });

  it("hợp lệ: chưa đăng ký lớp nào", () => {
    expect(checkScheduleConflict(target([slot(2, 1, 3)]), []).ok).toBe(true);
  });

  it("Chủ nhật hiển thị đúng tên", () => {
    const r = checkScheduleConflict(target([slot(8, 1, 2)]), [{ code: "X", courseName: "Y", schedule: [slot(8, 2, 3)] }]);
    expect(!r.ok && r.message).toContain("Chủ nhật");
  });

  it("rút gọn danh sách tuần", () => {
    expect(formatWeeks([1, 2, 3, 5, 7, 8])).toBe("1–3, 5, 7–8");
    expect(formatWeeks([4])).toBe("4");
  });
});

// ---------- LUẬT 4 ----------
describe("Luật 4 — giới hạn tín chỉ", () => {
  const limits = { minCredits: 14, maxCredits: 25 };

  it("hợp lệ: dưới mức tối đa", () => {
    expect(checkCreditLimit(18, 3, limits).ok).toBe(true);
  });

  it("biên: đúng bằng mức tối đa → được", () => {
    expect(checkCreditLimit(22, 3, limits).ok).toBe(true);
  });

  it("vi phạm: vượt 1 tín chỉ, thông báo có phép tính", () => {
    const r = checkCreditLimit(23, 3, limits);
    expect(!r.ok && r.code).toBe("CREDIT_LIMIT_EXCEEDED");
    expect(!r.ok && r.message).toContain("23 + 3 = 26");
  });

  it("biên: môn đầu tiên dưới mức tối thiểu vẫn được đăng ký (chỉ cảnh báo)", () => {
    expect(checkCreditLimit(0, 3, limits).ok).toBe(true);
    expect(creditStatus(3, limits)).toEqual({ total: 3, belowMin: true, remaining: 22 });
    expect(creditStatus(14, limits).belowMin).toBe(false);
  });
});

// ---------- LUẬT 5 ----------
describe("Luật 5 — trùng học phần & idempotent", () => {
  const enrolled = [{ classSectionId: "s1", classCode: "IT2101-01", courseId: "c1" }];

  it("hợp lệ: học phần khác", () => {
    expect(checkDuplicateCourse({ classSectionId: "s9", courseId: "c9", courseCode: "IT9" }, enrolled).ok).toBe(true);
  });

  it("vi phạm: lớp khác của cùng học phần → gợi ý hủy lớp cũ", () => {
    const r = checkDuplicateCourse({ classSectionId: "s2", courseId: "c1", courseCode: "IT2101" }, enrolled);
    expect(!r.ok && r.code).toBe("DUPLICATE_COURSE");
    expect(!r.ok && r.message).toContain("IT2101-01");
  });

  it("idempotent: đúng lớp đã đăng ký → ALREADY_ENROLLED (không phải DUPLICATE_COURSE)", () => {
    const r = checkDuplicateCourse({ classSectionId: "s1", courseId: "c1", courseCode: "IT2101" }, enrolled);
    expect(!r.ok && r.code).toBe("ALREADY_ENROLLED");
  });
});

// ---------- LUẬT 6 ----------
describe("Luật 6 — sĩ số (kiểm tra sớm)", () => {
  it("hợp lệ: còn chỗ", () => {
    expect(checkCapacity({ enrolledCount: 39, capacity: 40 }).ok).toBe(true);
    expect(seatsLeft({ enrolledCount: 39, capacity: 40 })).toBe(1);
  });

  it("biên: vừa đủ → đầy", () => {
    const r = checkCapacity({ enrolledCount: 40, capacity: 40 });
    expect(!r.ok && r.code).toBe("CLASS_FULL");
  });

  it("biên: dữ liệu lệch (vượt sĩ số) vẫn báo đầy, chỗ trống không âm", () => {
    expect(checkCapacity({ enrolledCount: 41, capacity: 40 }).ok).toBe(false);
    expect(seatsLeft({ enrolledCount: 41, capacity: 40 })).toBe(0);
  });
});

// ---------- TỔNG HỢP ----------
describe("evaluateRegistration — chạy luật 2–6", () => {
  const section: SectionInfo = {
    id: "s2",
    code: "IT2202-01",
    courseId: "c2",
    courseCode: "IT2202",
    courseName: "Mạng máy tính",
    credits: 3,
    capacity: 40,
    enrolledCount: 10,
    status: "open",
    schedule: [slot(2, 1, 3)],
  };
  const enrolledOne: EnrolledSection = {
    classSectionId: "s1",
    classCode: "IT2101-01",
    courseId: "c1",
    courseName: "Cơ sở dữ liệu",
    credits: 3,
    schedule: [slot(3, 1, 3)],
  };
  const ctx = (over: Partial<RegistrationContext> = {}): RegistrationContext => ({
    section,
    prerequisites: [],
    scores: new Map(),
    enrolled: [enrolledOne],
    limits: { minCredits: 14, maxCredits: 25 },
    ...over,
  });

  it("hợp lệ: không vi phạm", () => {
    expect(evaluateRegistration(ctx())).toEqual([]);
  });

  it("trả về ĐỦ các vi phạm theo thứ tự cố định", () => {
    const codes = evaluateRegistration(
      ctx({
        section: { ...section, enrolledCount: 40 },
        prerequisites: [{ courseId: "c0", code: "IT1101", name: "NMLT", minScore: 4 }],
        enrolled: [{ ...enrolledOne, schedule: [slot(2, 2, 2)], credits: 23 }],
      }),
    ).map((v) => v.code);
    expect(codes).toEqual(["PREREQUISITE_NOT_MET", "SCHEDULE_CONFLICT", "CREDIT_LIMIT_EXCEEDED", "CLASS_FULL"]);
  });

  it("đã đăng ký đúng lớp → chỉ báo ALREADY_ENROLLED (không báo trùng lịch với chính nó)", () => {
    const codes = evaluateRegistration(
      ctx({ enrolled: [{ ...enrolledOne, classSectionId: "s2", courseId: "c2", schedule: section.schedule }] }),
    ).map((v) => v.code);
    expect(codes).toEqual(["ALREADY_ENROLLED"]);
  });

  it("seatHeld: đã giữ chỗ nguyên tử → không xét sĩ số, các luật khác vẫn xét", () => {
    const full = { ...section, enrolledCount: 40 }; // số đã gồm chính chỗ vừa giữ
    expect(evaluateRegistration(ctx({ section: full, seatHeld: true }))).toEqual([]);
    expect(evaluateRegistration(ctx({ section: full })).map((v) => v.code)).toEqual(["CLASS_FULL"]);
    const clash = ctx({ section: full, seatHeld: true, enrolled: [{ ...enrolledOne, schedule: [slot(2, 2, 2)] }] });
    expect(evaluateRegistration(clash).map((v) => v.code)).toEqual(["SCHEDULE_CONFLICT"]);
  });

  it("lớp đã hủy → CLASS_NOT_AVAILABLE đứng đầu", () => {
    expect(evaluateRegistration(ctx({ section: { ...section, status: "cancelled" } }))[0].code).toBe("CLASS_NOT_AVAILABLE");
  });
});
