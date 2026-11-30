import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * LƯỚI AN TOÀN PHÂN QUYỀN (T8.04, red team RT14): mọi trang trong khu vực đăng nhập phải gọi
 * `await requirePageUser("<vai trò của khu vực>")` là CÂU LỆNH ĐẦU của component trang (CLAUDE.md mục 5 — layout và page
 * render song song, kiểm tra ở layout không chặn được page). `db:check-guard` chỉ dò vài trang qua HTTP → quét tĩnh MỌI trang.
 * Giai đoạn 8 sửa 4 trang khu vực (gắn gợi ý lần đầu) → ca này canh để không ai chèn gì lên trước dòng kiểm tra.
 */

/** Khu vực → vai trò được phép (gọi nhầm vai trò cũng là lỗ phân quyền — review T8.04). */
const AREA_ROLE = { "sinh-vien": "student", "giang-vien": "lecturer", "quan-tri": "admin" } as const;
const AREAS = Object.keys(AREA_ROLE) as (keyof typeof AREA_ROLE)[];
const APP = path.join(process.cwd(), "src", "app");

/** Câu lệnh đầu tiên trong thân `export default async function` là `await requirePageUser("<role>")` (có thể gán biến). */
export function firstStatementIsGuard(source: string, role: string): boolean {
  const head = /export\s+default\s+async\s+function\s+\w*\s*\([^)]*\)[^{]*\{/.exec(source);
  if (!head) return false; // trang dạng arrow / không async / re-export → đỏ (an toàn: bắt viết lại cho đúng mẫu)
  const body = source
    .slice(head.index + head[0].length)
    .replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, ""); // bỏ khoảng trắng + chú thích đứng trước
  const guard = /^(const\s+(\w+|\{[^}]*\})\s*=\s*)?await\s+requirePageUser\(\s*"(\w+)"\s*\)/.exec(body);
  return guard !== null && guard[3] === role;
}

const pages = AREAS.flatMap((area) =>
  (fs.readdirSync(path.join(APP, area), { recursive: true }) as string[])
    .filter((f) => /^page\.(tsx|ts|jsx|js)$/.test(path.basename(f))) // mọi đuôi: trang .ts/.jsx mới cũng bị quét
    .map((f) => ({ file: path.join(area, f), role: AREA_ROLE[area] })),
);

describe("requirePageUser là câu lệnh đầu ở MỌI trang khu vực", () => {
  it("tìm thấy đủ trang của 3 khu vực", () => {
    for (const area of AREAS) expect(pages.filter((p) => p.file.startsWith(area)).length).toBeGreaterThanOrEqual(3);
  });

  it.each(pages.map((p) => [p.file, p.role]))("%s → %s", (file, role) => {
    expect(firstStatementIsGuard(fs.readFileSync(path.join(APP, file), "utf8"), role)).toBe(true);
  });

  it("tự kiểm: chèn 1 câu lệnh trước dòng kiểm tra → bị bắt; sai vai trò → bị bắt; chú thích đứng trước thì không sao", () => {
    const ok = `export default async function P({ params }: PageProps<"/x/[id]">) {\n  // ghi chú\n  const user = await requirePageUser("student"); // BẮT BUỘC\n}`;
    const bad = `export default async function P() {\n  const data = await getData();\n  await requirePageUser("admin");\n}`;
    const noGuard = `export default async function P() {\n  return null;\n}`;
    expect(firstStatementIsGuard(ok, "student")).toBe(true);
    expect(firstStatementIsGuard(ok, "admin"), "sai vai trò của khu vực").toBe(false);
    expect(firstStatementIsGuard(bad, "admin")).toBe(false);
    expect(firstStatementIsGuard(noGuard, "admin")).toBe(false);
  });
});
