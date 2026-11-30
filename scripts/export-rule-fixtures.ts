/**
 * BỘ ĐỐI CHIẾU (PARITY) TS ↔ PYTHON — Giai đoạn 6, phase 1.
 *
 * Luật đăng ký + thư viện thuần chạy ở HAI nơi: TS (xem trước trên trình duyệt, xếp TKB) và Python (máy chủ quyết
 * định). Script này sinh hàng trăm đầu vào NGẪU NHIÊN CÓ HẠT GIỐNG, chạy CHÍNH code TS, ghi {input, output} vào
 * backend/tests/fixtures/parity/*.json → pytest chạy bản Python trên cùng đầu vào và so khớp.
 * Sửa luật TS mà quên sửa Python (hoặc ngược lại) → test đỏ. "Một nguồn chân lý, hai môi trường chạy."
 *
 * Chạy: `npm run parity` (xuất fixture + chạy pytest parity).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { semesterIndexOf, termLabelOf } from "@/lib/academic";
import { csvCell, safeFileName, toCsv, type CsvCell } from "@/lib/csv";
import { formatDateTimeVN, formatDateVN, formatLongDateVN, parseDateTimeVN, parseDateVN, toDateInputVN, toDateTimeInputVN } from "@/lib/datetime";
import { academicRank, computeFinalScore, cumulativeAverage, isPassed, round1, toLetterGrade, weightedAverage, type ScoreWeights } from "@/lib/grading";
import { buildTimetableIcs, escapeIcsText, foldIcsLine, sessionDate, type IcsSession } from "@/lib/ics";
import { escapeHtml, htmlToPlainText, plainTextToHtml } from "@/lib/plain-text-html";
import { findPrerequisiteCycle } from "@/lib/prerequisite-graph";
import { areaOfPath, isRole, safeRedirectPath } from "@/lib/roles";
import { slugify } from "@/lib/slug";
import {
  buildBestScores,
  buildSchedules,
  checkCancelAllowed,
  checkCancelWindow,
  checkPrerequisites,
  creditStatus,
  evaluateRegistration,
  formatDateTimeVN as ruleFormatDateTimeVN,
  formatOverlapPeriods,
  formatWeeks,
  isStudentEligible,
  pickOpenPeriod,
  scoreTimetable,
  seatsLeft,
  sharedWeeks,
  slotsConflict,
  type BuilderCourse,
  type EnrolledSection,
  type PeriodInfo,
  type PrerequisiteRequirement,
  type SchedulePreferences,
  type SectionInfo,
  type Slot,
  type StudentInfo,
} from "@/server/rules";
import { vietnameseName } from "./lib/names";
import { createRandom } from "./lib/random";

const OUT = join(process.cwd(), "backend", "tests", "fixtures", "parity");
const rnd = createRandom(20261111);

const write = (name: string, cases: unknown[]) => {
  mkdirSync(OUT, { recursive: true });
  // mỗi ca 1 dòng: tệp gọn, diff git dễ đọc khi luật đổi
  writeFileSync(join(OUT, `${name}.json`), "[\n" + cases.map((c) => JSON.stringify(c)).join(",\n") + "\n]\n", "utf8");
  console.log(`  ${name}.json — ${cases.length} ca`);
};

const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const iso = (d: Date) => d.toISOString();

// ---------------------------------------------------------------- dữ liệu sinh ngẫu nhiên
function genWeeks(): number[] {
  switch (rnd.int(0, 4)) {
    case 0:
      return range(15, 1);
    case 1:
      return range(8, 0).map((i) => i * 2 + 1); // tuần lẻ 1–15
    case 2:
      return range(8, 1).map((i) => i * 2); // tuần chẵn 2–16
    case 3: {
      const from = rnd.int(1, 10);
      return range(rnd.int(1, 8), from);
    }
    default:
      return [...new Set(range(rnd.int(1, 10)).map(() => rnd.int(1, 20)))].sort((a, b) => a - b);
  }
}

function genSlot(dense = true): Slot {
  const start = dense ? rnd.int(1, 8) : rnd.int(1, 15);
  const end = Math.min(16, start + rnd.int(0, 3));
  return { dayOfWeek: dense ? rnd.int(2, 4) : rnd.int(2, 8), startPeriod: start, endPeriod: end, weeks: genWeeks() };
}

const COURSES = range(8).map((i) => ({
  id: `c${i}`,
  code: `SE30${String(i).padStart(2, "0")}`,
  name: ["Lập trình Web", "Cơ sở dữ liệu", "Kiểm thử phần mềm", "Đồ án, thực tập", 'Trí tuệ "nhân tạo"', "Mạng máy tính", "Toán rời rạc", "Phân tích thiết kế"][i],
  credits: rnd.int(1, 4),
}));

function genSection(course = rnd.pick(COURSES), idx = rnd.int(1, 3)): SectionInfo {
  const capacity = rnd.int(10, 60);
  return {
    id: `${course.id}-s${idx}`,
    code: `${course.code}-0${idx}`,
    courseId: course.id,
    courseCode: course.code,
    courseName: course.name,
    credits: course.credits,
    capacity,
    enrolledCount: rnd.chance(0.3) ? capacity : rnd.int(0, capacity),
    status: rnd.chance(0.1) ? "cancelled" : "open",
    schedule: range(rnd.int(1, 2)).map(() => genSlot()),
  };
}

function genScore(): number {
  // điểm thang 10: số nguyên, 1 hoặc 2 chữ số thập phân (gồm cả ca biên làm tròn)
  const raw = rnd.next() * 10;
  switch (rnd.int(0, 3)) {
    case 0:
      return Math.round(raw);
    case 1:
      return Math.round(raw * 10) / 10;
    case 2:
      return Math.round(raw * 100) / 100;
    default:
      return rnd.pick([0, 3.95, 4, 4.05, 4.5, 5, 5.45, 5.5, 6.45, 6.5, 7.95, 8, 8.45, 8.49, 8.5, 10]);
  }
}

// ---------------------------------------------------------------- luật 2–6
function rules() {
  const evaluate: unknown[] = [];
  for (let i = 0; i < 300; i++) {
    const section = genSection();
    const enrolled: EnrolledSection[] = range(rnd.int(0, 5)).map(() => {
      const s = rnd.chance(0.08) ? section : genSection();
      return { classSectionId: s.id, classCode: s.code, courseId: s.courseId, courseName: s.courseName, credits: s.credits, schedule: s.schedule };
    });
    const prerequisites: PrerequisiteRequirement[] = rnd
      .shuffle(COURSES.filter((c) => c.id !== section.courseId))
      .slice(0, rnd.int(0, 3))
      .map((c) => ({ courseId: c.id, code: c.code, name: c.name, minScore: rnd.pick([4, 5, 5.5]) }));
    const grades = range(rnd.int(0, 8)).map(() => ({ courseId: rnd.pick(COURSES).id, finalScore: rnd.chance(0.15) ? null : genScore() }));
    const limits = { minCredits: rnd.int(10, 14), maxCredits: rnd.int(8, 25) };
    const seatHeld = rnd.chance(0.5);
    const scores = buildBestScores(grades);
    const out = evaluateRegistration({ section, prerequisites, scores, enrolled, limits, seatHeld });
    evaluate.push({ input: { section, prerequisites, grades, enrolled, limits, seatHeld }, output: out });
  }
  write("evaluate_registration", evaluate);

  const prereq: unknown[] = range(150).map(() => {
    const grades = range(rnd.int(0, 10)).map(() => ({ courseId: rnd.pick(COURSES).id, finalScore: rnd.chance(0.15) ? null : genScore() }));
    const requirements = rnd.shuffle(COURSES).slice(0, rnd.int(0, 4)).map((c) => ({ courseId: c.id, code: c.code, name: c.name, minScore: rnd.pick([4, 5, 5.5]) }));
    const best = buildBestScores(grades);
    return { input: { grades, requirements }, output: { best: Object.fromEntries(best), result: checkPrerequisites(requirements, best) } };
  });
  write("prerequisites", prereq);

  const slots: unknown[] = range(300).map(() => {
    const a = genSlot(rnd.chance(0.7));
    const b = genSlot(rnd.chance(0.7));
    return { input: { a, b }, output: { conflict: slotsConflict(a, b), shared: sharedWeeks(a, b), overlap: formatOverlapPeriods(a, b), weeks: formatWeeks(sharedWeeks(a, b)) } };
  });
  write("slots", slots);

  const credits: unknown[] = range(80).map(() => {
    const total = rnd.int(0, 30);
    const limits = { minCredits: rnd.int(0, 15), maxCredits: rnd.int(10, 30) };
    return { input: { total, limits }, output: creditStatus(total, limits) };
  });
  const seats: unknown[] = range(40).map(() => {
    const s = { capacity: rnd.int(0, 50), enrolledCount: rnd.int(0, 60) };
    return { input: s, output: seatsLeft(s) };
  });
  write("credit_status", credits);
  write("seats_left", seats);
}

// ---------------------------------------------------------------- luật 1 — đợt đăng ký
function periods() {
  const base = Date.UTC(2026, 10, 16, 1, 0, 0); // 08:00 16/11/2026 giờ VN
  const MAJORS = ["m1", "m2", "m3"];
  const COHORTS = [2022, 2023, 2024, 2025];
  const cases: unknown[] = [];
  for (let i = 0; i < 250; i++) {
    const ps: PeriodInfo[] = range(rnd.int(0, 4)).map((j) => {
      const openAt = new Date(base + rnd.int(-96, 96) * 30 * 60_000);
      const closeAt = new Date(openAt.getTime() + rnd.int(1, 200) * 30 * 60_000);
      const cancelDeadline = rnd.chance(0.5) ? null : new Date(openAt.getTime() + rnd.int(-10, 250) * 30 * 60_000);
      return {
        id: `p${j}`,
        name: `Đợt ${j + 1}`,
        openAt,
        closeAt,
        cancelDeadline,
        targetCohorts: rnd.chance(0.5) ? [] : rnd.shuffle(COHORTS).slice(0, rnd.int(1, 3)),
        targetMajorIds: rnd.chance(0.5) ? [] : rnd.shuffle(MAJORS).slice(0, rnd.int(1, 2)),
      };
    });
    const student: StudentInfo = { id: "sv", cohort: rnd.pick(COHORTS), majorId: rnd.pick(MAJORS), status: rnd.chance(0.9) ? "dang-hoc" : rnd.pick(["bao-luu", "thoi-hoc"]) };
    // 40% ca: `now` rơi ĐÚNG mốc biên (mở / đóng / hạn hủy) ± 1 ms — nơi dễ sai `<` với `<=` nhất
    const edges = ps.flatMap((p) => [p.openAt, p.closeAt, ...(p.cancelDeadline ? [p.cancelDeadline] : [])]);
    const now =
      edges.length > 0 && rnd.chance(0.4)
        ? new Date(rnd.pick(edges).getTime() + rnd.pick([0, 0, -1, 1]))
        : new Date(base + rnd.int(-120, 320) * 30 * 60_000 + rnd.pick([0, 0, 0, -1, 1]));
    const pick = pickOpenPeriod(ps, student, now);
    cases.push({
      input: { periods: ps.map((p) => ({ ...p, openAt: iso(p.openAt), closeAt: iso(p.closeAt), cancelDeadline: p.cancelDeadline ? iso(p.cancelDeadline) : null })), student, now: iso(now) },
      output: {
        pick: pick.ok ? { ok: true, periodId: pick.period.id } : pick,
        cancelAllowed: checkCancelAllowed(ps, student, now),
        cancelWindow: ps.map((p) => checkCancelWindow(p, now)),
        eligible: ps.map((p) => isStudentEligible(p, student)),
      },
    });
  }
  write("periods", cases);
}

// ---------------------------------------------------------------- điểm
function grading() {
  const WEIGHTS: ScoreWeights[] = [
    { attendance: 10, midterm: 30, final: 60 },
    { attendance: 20, midterm: 30, final: 50 },
    { attendance: 0, midterm: 40, final: 60 },
    { attendance: 15, midterm: 25, final: 60 },
  ];
  const final: unknown[] = range(300).map(() => {
    const parts = { attendance: rnd.chance(0.07) ? null : genScore(), midterm: rnd.chance(0.07) ? null : genScore(), final: rnd.chance(0.07) ? null : genScore() };
    const weights = rnd.pick(WEIGHTS);
    const score = computeFinalScore(parts, weights);
    return { input: { parts, weights }, output: { score, letter: score === null ? null : toLetterGrade(score), passed: isPassed(score) } };
  });
  write("final_score", final);

  const special = [0.05, 0.15, 0.25, 0.35, 0.45, 1.005, 2.675, 7.25, 8.45, 8.449999, 4.95, 9.95, 3.85, 6.65, 1.15, 5.55];
  const rounds: unknown[] = [...special, ...range(150).map(() => Math.round(rnd.next() * 10_000) / 1000)].map((v) => ({ input: v, output: round1(v) }));
  write("round1", rounds);

  const avgs: unknown[] = range(150).map(() => {
    const rows = range(rnd.int(0, 12)).map(() => ({ courseId: rnd.pick(COURSES).id, credits: rnd.int(1, 4), finalScore: rnd.chance(0.12) ? null : genScore() }));
    const w = weightedAverage(rows);
    const c = cumulativeAverage(rows);
    return { input: rows, output: { weighted: w, cumulative: c, rank: c ? academicRank(c.gpa4) : null } };
  });
  write("averages", avgs);

  const letters: unknown[] = [...range(101).map((i) => i / 10), 8.49, 7.99, 6.49, 5.49, 4.99, 3.99, ...range(40).map(() => genScore())].map((v) => ({
    input: v,
    output: { letter: toLetterGrade(v), rank: academicRank(v / 2.5) },
  }));
  write("letters", letters);
}

// ---------------------------------------------------------------- ngày giờ VN
function datetimes() {
  const cases: unknown[] = range(200).map(() => {
    const d = new Date(Date.UTC(2025, 0, 1) + Math.floor(rnd.next() * 4 * 365 * 86_400_000));
    return {
      input: iso(d),
      output: { date: toDateInputVN(d), dateTime: toDateTimeInputVN(d), fDate: formatDateVN(d), fDateTime: formatDateTimeVN(d), long: formatLongDateVN(d), rule: ruleFormatDateTimeVN(d) },
    };
  });
  write("datetimes", cases);

  const parses: unknown[] = range(100).map(() => {
    const y = rnd.int(2025, 2028);
    const m = String(rnd.int(1, 12)).padStart(2, "0");
    const dd = String(rnd.int(1, 28)).padStart(2, "0");
    const hh = String(rnd.int(0, 23)).padStart(2, "0");
    const mm = String(rnd.pick([0, 15, 30, 59])).padStart(2, "0");
    const date = `${y}-${m}-${dd}`;
    return { input: { date, dateTime: `${date}T${hh}:${mm}` }, output: { start: iso(parseDateVN(date)), end: iso(parseDateVN(date, true)), dateTime: iso(parseDateTimeVN(`${date}T${hh}:${mm}`)) } };
  });
  write("parse_dates", parses);
}

// ---------------------------------------------------------------- đồ thị tiên quyết
function graphs() {
  const nodes = range(9).map((i) => `n${i}`);
  const cases: unknown[] = range(200).map(() => {
    const graph: Record<string, string[]> = {};
    for (const n of nodes) if (rnd.chance(0.6)) graph[n] = rnd.shuffle(nodes.filter((x) => x !== n)).slice(0, rnd.int(0, 3));
    const course = rnd.pick(nodes);
    const next = rnd.shuffle(nodes).slice(0, rnd.int(0, 3));
    return { input: { graph: Object.entries(graph), course, next }, output: findPrerequisiteCycle(new Map(Object.entries(graph)), course, next) };
  });
  write("prerequisite_cycle", cases);
}

// ---------------------------------------------------------------- CSV
type CellSpec = string | number | null | { special: "NaN" | "Infinity" | "-Infinity" | "undefined" | "-0" };
function decodeCell(c: CellSpec): CsvCell {
  if (c === null || typeof c !== "object") return c;
  return { NaN: Number.NaN, Infinity: Infinity, "-Infinity": -Infinity, undefined, "-0": -0 }[c.special];
}
function csv() {
  const POOL: CellSpec[] = [
    "=SUM(A1:A9)", "+84 912", "-5", "@cmd", "\tTab", "\rCR", "a,b", 'Nói "xin chào"', " đầu", "cuối ", "Nguyễn Văn Ánh", "dòng 1\ndòng 2", "", "=", "bình thường",
    "x\r\ny", " nbsp", "Đặng Thị Ngọc", 0, 1, 2.5, 10, 7.25, 1e21, 0.1 + 0.2, null,
    { special: "NaN" }, { special: "Infinity" }, { special: "-Infinity" }, { special: "undefined" }, { special: "-0" },
  ];
  const cells: unknown[] = POOL.map((c) => ({ input: c, output: csvCell(decodeCell(c)) }));
  write("csv_cell", cells);
  const tables: unknown[] = range(40).map(() => {
    const rows = range(rnd.int(0, 4)).map(() => range(rnd.int(1, 5)).map(() => rnd.pick(POOL)));
    return { input: rows, output: toCsv(rows.map((r) => r.map(decodeCell))) };
  });
  write("csv_table", tables);
  const names = ["Bảng điểm SE3005-01 HK2 2026–2027.csv", "a/b\\c:d*e?.csv", "lop..csv", "   ", "Đồ án—tốt nghiệp.ics", "ok_name-1.csv", "x---y", "Lịch dạy gv001"];
  write("safe_file_name", names.map((n) => ({ input: n, output: safeFileName(n) })));
}

// ---------------------------------------------------------------- văn bản (tin tức, slug)
const FRAGMENTS = [
  "Thông báo lịch thi học kỳ 2",
  "Xem tại https://phongdaotao.ntt.edu.vn/tin-tuc/123.",
  "- Mục một",
  "- Mục hai: http://a.b/c?d=1&e=2",
  "• Gạch đầu dòng tròn",
  "<script>alert('x')</script>",
  'Thuộc tính "on" & ký tự \'nháy\'',
  "Đăng ký học phần — Đợt 1",
  "   khoảng trắng   ",
  "",
  "ĐẠI HỌC Nguyễn Tất Thành",
  "a<b>c",
  "(xem https://x.y/z).",
];
function texts() {
  const cases: unknown[] = range(150).map(() => {
    const blocks = range(rnd.int(1, 4)).map(() => range(rnd.int(1, 3)).map(() => rnd.pick(FRAGMENTS)).join(rnd.chance(0.3) ? "\r\n" : "\n"));
    const text = blocks.join(rnd.pick(["\n\n", "\n\n\n", "\r\n\r\n"]));
    const html = plainTextToHtml(text);
    return { input: text, output: { escaped: escapeHtml(text), html, back: htmlToPlainText(html), slug: slugify(text) } };
  });
  write("texts", cases);
  const slugs = ["Khoa Công nghệ thông tin", "ĐẠI HỌC Đà Nẵng", "  --Ứng dụng AI--  ", "Kỹ thuật phần mềm (CLC)", "Tiếng Việt: ằắẳẵặ ềếểễệ ờớởỡợ ừứửữự ỳýỷỹỵ", "", "!!!", "C++ & C#", "100% học phí"];
  write("slugify", slugs.map((s) => ({ input: s, output: slugify(s) })));
}

// ---------------------------------------------------------------- lịch .ics
function ics() {
  const sessions = (): IcsSession[] =>
    range(rnd.int(0, 4)).map((i) => {
      const c = rnd.pick(COURSES);
      const start = rnd.int(1, 16);
      return {
        key: `sec${i}-${rnd.int(0, 2)}`,
        courseCode: c.code,
        title: c.name,
        subtitle: `${c.code}-0${rnd.int(1, 3)} · ${rnd.pick(["A.301", "B.205; Lab", "Phòng máy, tầng 3", "Trực tuyến\\Zoom"])}`,
        dayOfWeek: rnd.int(2, 8),
        startPeriod: start,
        endPeriod: rnd.chance(0.1) ? 17 : Math.min(16, start + rnd.int(0, 3)),
        weeks: rnd.chance(0.2) ? [3, 1, 2, 2] : genWeeks().slice(0, 5),
      };
    });
  const builds: unknown[] = range(40).map(() => {
    const semesterStart = iso(new Date(Date.UTC(2027, 1, 14, 17, 0, 0) + rnd.int(-20, 20) * 86_400_000 + rnd.pick([0, 7 * 3_600_000, 16 * 3_600_000])));
    const input = { calendarName: rnd.pick(["TKB HK2 2026–2027", "Lịch dạy; GV, gv001"]), semesterStart, sessions: sessions(), now: new Date(Date.UTC(2026, 10, 11, 3, 0, 0)) };
    return { input: { ...input, now: iso(input.now) }, output: buildTimetableIcs(input) };
  });
  write("ics_build", builds);
  const lines = range(60).map(() => {
    const line = range(rnd.int(1, 30)).map(() => rnd.pick(["ab", "Đăng ký ", "ữ", "x", "Trường Đại học Nguyễn Tất Thành ", "😀", ";", ",", "\\"])).join("");
    return { input: line, output: { fold: foldIcsLine(`SUMMARY:${line}`), escaped: escapeIcsText(line) } };
  });
  write("ics_lines", lines);
  const dates = range(80).map(() => {
    const start = new Date(Date.UTC(2026, rnd.int(0, 11), rnd.int(1, 28), rnd.pick([0, 16, 17, 23]), 0, 0));
    const week = rnd.int(1, 20);
    const day = rnd.int(2, 8);
    return { input: { start: iso(start), week, day }, output: sessionDate(start, week, day) };
  });
  write("ics_session_date", dates);
}

// ---------------------------------------------------------------- học kỳ, vai trò
function misc() {
  const sem = range(80).map(() => {
    const cohort = rnd.int(2019, 2026);
    const year = rnd.int(2018, 2029);
    const term = rnd.int(1, 3);
    const index = rnd.int(1, 12);
    return { input: { cohort, academicYear: `${year}-${year + 1}`, term, index }, output: { index: semesterIndexOf(cohort, `${year}-${year + 1}`, term), label: termLabelOf(cohort, index) } };
  });
  sem.push({ input: { cohort: 2024, academicYear: "abcd-2025", term: 1, index: 1 }, output: { index: semesterIndexOf(2024, "abcd-2025", 1), label: termLabelOf(2024, 1) } });
  write("semester_index", sem);
  const paths = [
    "/sinh-vien", "/sinh-vien/dang-ky-hoc-phan", "/sinh-vienx", "/quan-tri/lop?x=1", "//evil.com", "/\\evil", "https://evil.com", "", "/", "/giang-vien/lop/1", "/thong-bao", "sinh-vien",
    // ký tự điều khiển — trình duyệt bỏ tab/xuống dòng → "//evil.example" (review bảo mật T6.02)
    "/\t/evil.example", "/\n/evil.example", "/sinh-vien\r\n", "/sinh-vien/\u0000x", "/\u007f/evil",
  ];
  const roles = paths.flatMap((p) =>
    (["student", "lecturer", "admin"] as const).map((role) => ({ input: { path: p, role }, output: { area: areaOfPath(p), redirect: safeRedirectPath(p || null, role), isRole: isRole(role) } })),
  );
  write("roles", roles);
}

// ---------------------------------------------------------------- sắp tên tiếng Việt (ICU "vi") — danh sách lớp (T6.04)
function viSort() {
  // CHÍNH comparator của buildRoster (grade.service.ts): tên (chữ cuối) rồi cả họ tên, localeCompare "vi"
  const last = (n: string) => n.trim().split(/\s+/).pop() ?? n;
  const cmp = (a: string, b: string) => last(a).localeCompare(last(b), "vi") || a.localeCompare(b, "vi");
  const TRICKY = ["Nguyễn Văn An", "Nguyễn Văn Ân", "Nguyễn Văn Ấn", "Trần Thị Anh", "Lê Ảnh", "Phạm Ãnh", "Võ Ánh", "Đỗ Ạnh", "Hoàng Ăn",
    "Đặng Đức", "Bùi Dũng", "Ngô Duy", "Hồ Ơn", "Dương Ổn", "Lý Ôn", "Mai On", "Vũ Ưng", "Đinh Uông", "Trịnh Ủy", "Lâm Úy", "Hà Uy",
    "Nguyễn Hoà", "Nguyễn Hòa", "Trần Thuý", "Trần Thúy", "le an", "LÊ AN", "Lê An", "  Phan  Khoa  ", "Tô Vy", "Tô Vỹ", "Tô Vĩ"];
  const cases: unknown[] = [{ input: TRICKY, output: [...TRICKY].sort(cmp) }];
  for (let i = 0; i < 150; i++) {
    const names = range(rnd.int(2, 12)).map(() => (rnd.chance(0.15) ? rnd.pick(TRICKY) : vietnameseName(rnd)));
    cases.push({ input: names, output: [...names].sort(cmp) });
  }
  write("vi_sort", cases);
}

// ---------------------------------------------------------------- Gđ 12: chấm TKB (T5.04) — port sang Python cho phân bổ nguyện vọng
function genPrefs(): SchedulePreferences {
  return {
    avoidEarly: rnd.chance(0.5),
    avoidEvening: rnd.chance(0.5),
    compactDays: rnd.chance(0.5),
    freeDay: rnd.chance(0.4) ? rnd.int(2, 8) : null,
    minimizeGaps: rnd.chance(0.5),
    allowFull: false,
  };
}

function timetableScore() {
  // CHÍNH scoreTimetable (khớp từng trường + từng chữ của `reasons`), kể cả 2 buổi cùng tiết bắt đầu (thứ tự đầu vào giữ nguyên)
  const cases: unknown[] = range(400).map(() => {
    const slots = range(rnd.int(0, 8)).map(() => genSlot(rnd.chance(0.5)));
    const prefs = genPrefs();
    return { input: { slots, prefs }, output: scoreTimetable(slots, prefs) };
  });
  write("timetable_score", cases);
}

/**
 * Ca "mơ hồ": 2 buổi CÙNG thứ + cùng tiết bắt đầu + khác tiết kết thúc (chỉ có khi học cách tuần) mà cùng nằm được trong 1 TKB.
 * "Giờ trống" của scoreTimetable khi đó phụ thuộc buổi nào đứng trước trong mảng (sắp ổn định theo tiết bắt đầu); bản Python
 * sắp thêm theo tiết kết thúc để mức phạt KHÔNG phụ thuộc thứ tự đầu vào (tất định — T5) → bỏ các ca này khỏi bộ so giá trị tối ưu.
 */
function ambiguousGap(groups: { key: string; slots: Slot[] }[]): boolean {
  const all = groups.flatMap((g) => g.slots.map((s) => ({ s, course: g.key.split("#")[0], key: g.key })));
  return all.some((a, i) =>
    all.some(
      (b, j) =>
        j > i &&
        // 2 lớp khác nhau của CÙNG học phần không bao giờ cùng nằm trong 1 TKB
        !(a.course === b.course && a.key !== b.key) &&
        a.s.dayOfWeek === b.s.dayOfWeek &&
        a.s.startPeriod === b.s.startPeriod &&
        a.s.endPeriod !== b.s.endPeriod,
    ),
  );
}

function scheduleOptimum() {
  // Giá trị TỐI ƯU (mức phạt nhỏ nhất) của xếp TKB: TS buildSchedules (top-1) vs Python best_sections — phá hòa 2 bên khác nhau có chủ đích
  const cases: unknown[] = [];
  while (cases.length < 300) {
    const courses: BuilderCourse[] = range(rnd.int(1, 4)).map((k) => ({
      id: `c${k}`,
      code: `SE40${k}0`,
      name: `Học phần ${k}`,
      credits: rnd.int(1, 4),
      sections: range(rnd.int(1, 3)).map((j) => ({
        id: `c${k}-s${j}`,
        code: `SE40${k}0-0${j + 1}`,
        schedule: range(rnd.int(1, 2)).map(() => genSlot(rnd.chance(0.4))),
        full: rnd.chance(0.15),
      })),
    }));
    const fixed = range(rnd.int(0, 2)).map((j) => ({ code: `SE49${j}0-01`, schedule: [genSlot(rnd.chance(0.4))] }));
    const prefs = genPrefs();
    const groups = [
      ...fixed.map((f) => ({ key: `fixed#${f.code}`, slots: f.schedule })),
      ...courses.flatMap((c) => c.sections.map((s) => ({ key: `${c.id}#${s.id}`, slots: s.schedule }))),
    ];
    if (ambiguousGap(groups)) continue;
    const res = buildSchedules({ courses, fixed, fixedCredits: 0, maxCredits: 99, prefs, topK: 1 });
    if (res.truncated) continue;
    cases.push({ input: { courses, fixed, prefs }, output: { penalty: res.options[0]?.penalty ?? null, problem: res.problem?.kind ?? null } });
  }
  write("schedule_optimum", cases);
}

console.log(`Ghi bộ đối chiếu vào ${OUT}`);
rules();
periods();
grading();
datetimes();
graphs();
csv();
texts();
ics();
misc();
viSort(); // không làm đổi chuỗi ngẫu nhiên của các bộ đối chiếu đã có
// Gđ 12 — thêm SAU viSort(): các tệp cũ giữ nguyên từng byte
timetableScore();
scheduleOptimum(); // CUỐI
