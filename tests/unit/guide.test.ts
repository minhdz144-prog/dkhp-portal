import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_CONTENT, GUIDES, guidesByRole, ROLE_SECTIONS } from "@/lib/guide";
import { GUIDE_FAQ } from "@/lib/guide/faq";
import { guideHrefForRole } from "@/lib/guide/links";
import { featureIdFromHash, mediaSrc, nextFeatureId, stepIndexAt } from "@/lib/guide/player";
import { PUBLIC_NAV } from "@/lib/public-nav";
import { SHOW_ACTIONS_OPTIONS, VIDEO_SETTINGS } from "../guide/recorder";

/**
 * HƯỚNG DẪN SỬ DỤNG CÓ VIDEO (Giai đoạn 8, T8.01).
 * Hợp đồng nội dung ↔ video: video do `npm run guide:record` quay; quay lại thì các ca ở đây phải vẫn xanh.
 */

/** Ngân sách (spike P1, 16/11): 1280×800 @ 15 fps, mã hóa lại VP9 crf 36 → đo 0,55 MB / 21,8 s. */
const MAX_VIDEO_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_DURATION = 45;
const MEDIA_DIR = path.join(process.cwd(), "public", "media", "huong-dan");

/**
 * Chữ không được xuất hiện trong nội dung hướng dẫn (T7.07 + RT1: không lộ mật khẩu mẫu, không đẩy về trang trường).
 * Như `brandIssues` (a11y.spec): tên cũ "Lộ Trình" phân biệt hoa thường — "lộ trình" là tên TÍNH NĂNG, được giữ.
 */
const FORBIDDEN = [/\bdemo\b/i, /Lộ Trình/, /LoTrinh/i, /ntt\.edu\.vn/i];

function allStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (value && typeof value === "object") return Object.values(value).flatMap(allStrings);
  return [];
}

describe("player — hàm thuần", () => {
  const chapters = [
    { id: "a", t: 1 },
    { id: "b", t: 4 },
    { id: "c", t: 9.5 },
  ];
  it("stepIndexAt: trước bước 1 → −1; đúng mốc → bước đó; giữa → bước trước; sau cùng → bước cuối", () => {
    expect(stepIndexAt(chapters, 0)).toBe(-1);
    expect(stepIndexAt(chapters, 1)).toBe(0);
    expect(stepIndexAt(chapters, 3.99)).toBe(0);
    expect(stepIndexAt(chapters, 4)).toBe(1);
    expect(stepIndexAt(chapters, 30)).toBe(2);
    expect(stepIndexAt([], 5)).toBe(-1);
  });

  it("nextFeatureId vòng lại đầu; id lạ → đầu", () => {
    expect(nextFeatureId(["x", "y", "z"], "x")).toBe("y");
    expect(nextFeatureId(["x", "y", "z"], "z")).toBe("x");
    expect(nextFeatureId(["x", "y", "z"], "khong-co")).toBe("x");
  });

  it("featureIdFromHash chỉ nhận id có thật", () => {
    const ids = ["dang-ky-hoc-phan", "hang-cho"];
    expect(featureIdFromHash("#hang-cho", ids)).toBe("hang-cho");
    expect(featureIdFromHash("hang-cho", ids)).toBe("hang-cho");
    expect(featureIdFromHash("#khong-co", ids)).toBeNull();
    expect(featureIdFromHash("#%E0%A4%A", ids)).toBeNull(); // mã hóa hỏng không ném lỗi
    expect(featureIdFromHash("", ids)).toBeNull();
  });

  it("mediaSrc có ?v=hash cho cả video lẫn ảnh bìa, đường dẫn /media/huong-dan (không trùng tiền tố trang /huong-dan — RT2)", () => {
    const m = { file: "hang-cho-dt", hash: "abc123" };
    expect(mediaSrc(m, "webm")).toBe("/media/huong-dan/hang-cho-dt.webm?v=abc123");
    expect(mediaSrc(m, "jpg")).toBe("/media/huong-dan/hang-cho-dt.jpg?v=abc123");
  });
});

describe("bộ quay — không lộ gì trong video (RT1)", () => {
  it("tiêu đề hành động của showActions LUÔN ẩn (nếu hiện sẽ in `Fill \"<mật khẩu>\"`)", () => {
    expect(SHOW_ACTIONS_OPTIONS.style.title).toMatch(/display:\s*none/);
  });

  it("khổ video máy tính = khung nhìn 1280×800, điện thoại 412×914 (số chẵn)", () => {
    expect(VIDEO_SETTINGS.may.size).toEqual({ width: 1280, height: 800 });
    expect(VIDEO_SETTINGS.dt.size).toEqual({ width: 412, height: 914 });
  });
});

describe("nội dung hướng dẫn", () => {
  it("11 chức năng: 7 sinh viên (có bản điện thoại), 1 giảng viên, 3 Phòng Đào tạo; id không trùng", () => {
    expect(GUIDE_CONTENT).toHaveLength(11);
    expect(new Set(GUIDE_CONTENT.map((g) => g.id)).size).toBe(11);
    expect(guidesByRole("student")).toHaveLength(7);
    expect(guidesByRole("student").every((g) => g.mobile)).toBe(true);
    expect(guidesByRole("lecturer").map((g) => g.id)).toEqual(["nhap-diem"]);
    expect(guidesByRole("admin").map((g) => g.id)).toEqual(["mo-dot-dang-ky", "lop-hoc-phan", "phan-bo-nguyen-vong"]);
    expect(ROLE_SECTIONS.map((s) => s.anchor)).toEqual(["sinh-vien", "giang-vien", "phong-dao-tao"]);
  });

  it.each(GUIDE_CONTENT.map((g) => [g.id, g] as const))("%s: 3–5 bước, id bước không trùng, pageHref là trang danh sách (không có id — RT12)", (_, g) => {
    expect(g.steps.length).toBeGreaterThanOrEqual(3);
    expect(g.steps.length).toBeLessThanOrEqual(5);
    expect(new Set(g.steps.map((s) => s.id)).size).toBe(g.steps.length);
    expect(g.pageHref).toMatch(/^\/[a-z0-9/-]*$/);
    expect(g.pageHref).not.toMatch(/[0-9a-f]{24}/);
  });

  it("không có chữ cấm (demo, tên cũ, mật khẩu mẫu, trang của trường)", () => {
    const strings = allStrings([GUIDE_CONTENT, ROLE_SECTIONS]);
    expect(strings.length).toBeGreaterThan(50);
    expect(strings.filter((s) => FORBIDDEN.some((re) => re.test(s)))).toEqual([]);
    // mẫu tự kiểm: bắt được chữ cấm thật
    expect(["bản demo", "Lộ Trình", "LoTrinh@2026", "phongdaotao.ntt.edu.vn"].every((s) => FORBIDDEN.some((re) => re.test(s)))).toBe(true);
  });
});

describe("câu hỏi thường gặp (T8.02 — RT12: không đẩy người đọc về Phòng Đào tạo THẬT của trường)", () => {
  it("5–6 câu, id không trùng, mỗi câu có trả lời", () => {
    expect(GUIDE_FAQ.length).toBeGreaterThanOrEqual(5);
    expect(GUIDE_FAQ.length).toBeLessThanOrEqual(6);
    expect(new Set(GUIDE_FAQ.map((f) => f.id)).size).toBe(GUIDE_FAQ.length);
    expect(GUIDE_FAQ.every((f) => f.q.endsWith("?") && f.a.length > 0)).toBe(true);
  });

  it("không chữ cấm, không bảo 'liên hệ Phòng Đào tạo'; giữ đúng câu tuyên bố + tách mật khẩu cổng trường", () => {
    const text = allStrings(GUIDE_FAQ).join("\n");
    expect(allStrings(GUIDE_FAQ).filter((s) => FORBIDDEN.some((re) => re.test(s)))).toEqual([]);
    expect(text).not.toMatch(/liên hệ (với )?Phòng (Quản lý )?Đào tạo/i);
    expect(text).toContain("cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành");
    expect(text).toMatch(/không dùng mật khẩu (trên )?cổng của trường/i);
  });
});

describe("liên kết tới hướng dẫn", () => {
  it("menu người dùng: mỗi vai trò → đúng mục của vai trò trên /huong-dan", () => {
    for (const s of ROLE_SECTIONS) expect(guideHrefForRole(s.role)).toBe(`/huong-dan#${s.anchor}`);
  });

  it("menu công khai có mục Hướng dẫn → /huong-dan", () => {
    expect(PUBLIC_NAV.some((i) => i.label === "Hướng dẫn" && i.href === "/huong-dan") ||
      PUBLIC_NAV.some((i) => i.children?.some((c) => c.label === "Hướng dẫn sử dụng" && c.href === "/huong-dan"))).toBe(true);
  });
});

describe("hợp đồng nội dung ↔ video (timeline.json máy sinh)", () => {
  const takes = GUIDES.flatMap((g) => [
    { g, device: "may" as const, media: g.media.may },
    ...(g.mobile ? [{ g, device: "dt" as const, media: g.media.dt }] : []),
  ]);

  it("đủ 18 video: 11 máy tính + 7 điện thoại", () => {
    expect(takes).toHaveLength(18);
    expect(takes.filter((t) => !t.media).map((t) => `${t.g.id}-${t.device}`)).toEqual([]);
  });

  it.each(takes.map((t) => [`${t.g.id}-${t.device}`, t] as const))("%s: mốc khớp bước, nằm trong thời lượng thật, tệp khớp số đo", (_, { g, device, media }) => {
    expect(media, "chưa quay — chạy npm run guide:record").not.toBeNull();
    if (!media) return;
    expect(media.chapters.map((c) => c.id)).toEqual(g.steps.map((s) => s.id));
    const ts = media.chapters.map((c) => c.t);
    expect(ts[0]).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < ts.length; i++) expect(ts[i], `mốc ${i + 1} phải sau mốc ${i}`).toBeGreaterThan(ts[i - 1]);
    expect(ts[ts.length - 1]).toBeLessThan(media.duration);
    expect(Math.abs(media.duration - media.seekableEnd)).toBeLessThan(0.5);
    expect(media.duration).toBeLessThanOrEqual(MAX_DURATION);
    expect({ w: media.width, h: media.height }).toEqual({ w: VIDEO_SETTINGS[device].size.width, h: VIDEO_SETTINGS[device].size.height });

    const video = path.join(MEDIA_DIR, `${media.file}.webm`);
    expect(fs.existsSync(path.join(MEDIA_DIR, `${media.file}.jpg`)), "thiếu ảnh bìa").toBe(true);
    const buf = fs.readFileSync(video);
    expect(buf.length).toBe(media.bytes);
    expect(createHash("sha1").update(buf).digest("hex").slice(0, 10)).toBe(media.hash);
    expect(media.bytes).toBeLessThanOrEqual(MAX_VIDEO_BYTES);
  });

  it("tổng dung lượng media trong ngân sách; không có tệp thừa", () => {
    const expected = new Set(takes.flatMap((t) => [`${t.g.id}-${t.device}.webm`, `${t.g.id}-${t.device}.jpg`]));
    const files = fs.existsSync(MEDIA_DIR) ? fs.readdirSync(MEDIA_DIR) : [];
    expect(files.filter((f) => !expected.has(f))).toEqual([]);
    const total = files.reduce((sum, f) => sum + fs.statSync(path.join(MEDIA_DIR, f)).size, 0);
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_BYTES);
  });
});
