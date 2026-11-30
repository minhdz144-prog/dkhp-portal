import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * LƯỚI AN TOÀN PHÂN QUYỀN cho ROUTE HANDLER (Gđ 12, red team: `db:check-guard` chỉ dò TRANG, `area-guard.test.ts` chỉ quét
 * `page.tsx`): mọi handler (`GET/POST/PUT/PATCH/DELETE`) trong `src/app/{sinh-vien,giang-vien,quan-tri}/**\/route.ts` phải có câu
 * lệnh ĐẦU là `await requireRole("<vai trò của khu vực>")` — tải tệp (CSV, .ics, dữ liệu của tôi) chứa dữ liệu cá nhân.
 * Ngoại lệ duy nhất: thân CHỈ là `redirect("<đường dẫn cố định>")` (không trả dữ liệu — vd. GET của tải dữ liệu của tôi).
 */

const AREA_ROLE = { "sinh-vien": "student", "giang-vien": "lecturer", "quan-tri": "admin" } as const;
const AREAS = Object.keys(AREA_ROLE) as (keyof typeof AREA_ROLE)[];
const APP = path.join(process.cwd(), "src", "app");
const HANDLER = /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\s*\([^)]*\)[^{]*\{/g;

/** Mỗi handler → câu lệnh đầu hợp lệ? (trả danh sách tên handler vi phạm) */
export function unguardedHandlers(source: string, role: string): string[] {
  const bad: string[] = [];
  for (const m of source.matchAll(HANDLER)) {
    const body = source.slice(m.index + m[0].length).replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, "");
    const guard = /^(const\s+(\w+|\{[^}]*\})\s*=\s*)?await\s+requireRole\(\s*"(\w+)"\s*\)/.exec(body);
    const onlyRedirect = /^redirect\(\s*"[^"]*"\s*\);?\s*\}/.test(body);
    if (!(guard && guard[3] === role) && !onlyRedirect) bad.push(m[1]);
  }
  return bad;
}

const routes = AREAS.flatMap((area) =>
  (fs.readdirSync(path.join(APP, area), { recursive: true }) as string[])
    .filter((f) => /^route\.(ts|js)$/.test(path.basename(f)))
    .map((f) => ({ file: path.join(area, f), role: AREA_ROLE[area] })),
);

describe("requireRole là câu lệnh đầu ở MỌI route handler khu vực", () => {
  it("tìm thấy route của cả 3 khu vực (CSV, .ics, dữ liệu của tôi, kết quả phân bổ)", () => {
    for (const area of AREAS) expect(routes.some((r) => r.file.startsWith(area)), area).toBe(true);
    expect(routes.some((r) => r.file.includes("dot-nguyen-vong"))).toBe(true);
  });

  it.each(routes.map((r) => [r.file, r.role]))("%s → %s", (file, role) => {
    const source = fs.readFileSync(path.join(APP, file), "utf8");
    expect(source).toMatch(HANDLER);
    expect(unguardedHandlers(source, role)).toEqual([]);
  });

  it("tự kiểm: thiếu kiểm tra / sai vai trò / kiểm tra sau câu lệnh khác → bị bắt; chỉ chuyển hướng → không sao", () => {
    const ok = `export async function GET(_r: Request) {\n  // ghi chú\n  const guard = await requireRole("admin");\n}`;
    const late = `export async function GET() {\n  const data = await load();\n  await requireRole("admin");\n}`;
    const wrongRole = `export async function POST() {\n  const guard = await requireRole("student");\n}`;
    const redirectOnly = `export async function GET() {\n  redirect("/sinh-vien/tai-khoan");\n}`;
    expect(unguardedHandlers(ok, "admin")).toEqual([]);
    expect(unguardedHandlers(late, "admin")).toEqual(["GET"]);
    expect(unguardedHandlers(wrongRole, "admin")).toEqual(["POST"]);
    expect(unguardedHandlers(redirectOnly, "student")).toEqual([]);
    expect(unguardedHandlers(`${ok}\n${late.replace("GET", "POST")}`, "admin")).toEqual(["POST"]);
  });
});
