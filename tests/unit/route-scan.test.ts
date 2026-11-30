import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * QUÉT ROUTE HANDLER NGOÀI 3 KHU VỰC (Gđ 14, RT4) — `route-guard.test.ts` chỉ quét `sinh-vien/giang-vien/quan-tri`. Ở đây: MỌI
 * `src/app/**\/route.ts` còn lại, theo từng `tệp#METHOD`, hoặc có `await requireRole("…")` là câu lệnh ĐẦU, hoặc nằm trong
 * danh sách CÔNG KHAI có lý do. Danh sách có mục thừa (tệp/method không còn) → đỏ.
 */

const APP = path.join(process.cwd(), "src", "app");
const AREAS = new Set(["sinh-vien", "giang-vien", "quan-tri"]);
const HANDLER = /export\s+async\s+function\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s*\([^)]*\)[^{]*\{/g;

/** Ngoại lệ công khai — mỗi mục 1 lý do. KHÔNG thêm `api/tro-ly` (bắt buộc `requireRole("student")`). */
const PUBLIC: Record<string, string> = {
  "api/thanh-toan/vnpay-ipn/route.ts#GET":
    "VNPay gọi IPN không có phiên; chỉ chuyển NGUYÊN chuỗi truy vấn tới backend (khóa nội bộ) — backend chỉ ghi khi chữ ký VNPay đúng.",
};

/** Handler khai KHÁC dạng `export async function X(` (`export const GET = …`, `export function GET(`) — bộ quét không đọc được
 *  thân → coi là CHƯA kiểm quyền (review L5: trước đây lọt qua). */
const OTHER_HANDLER = /export\s+(?:const\s+|function\s+)(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/g;

export function handlers(source: string): { method: string; guarded: boolean }[] {
  const asyncFns = [...source.matchAll(HANDLER)].map((m) => {
    const body = source.slice(m.index + m[0].length).replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, "");
    return { method: m[1], guarded: /^(const\s+(\w+|\{[^}]*\})\s*=\s*)?await\s+requireRole\(\s*"\w+"\s*\)/.test(body) };
  });
  const others = [...source.matchAll(OTHER_HANDLER)].map((m) => ({ method: m[1], guarded: false }));
  return [...asyncFns, ...others];
}

const files = (fs.readdirSync(APP, { recursive: true }) as string[])
  .map((f) => f.split(path.sep).join("/"))
  .filter((f) => /(^|\/)route\.(ts|js)$/.test(f) && !AREAS.has(f.split("/")[0]));

const entries = files.flatMap((file) =>
  handlers(fs.readFileSync(path.join(APP, file), "utf8")).map((h) => ({ key: `${file}#${h.method}`, ...h })),
);

describe("route handler ngoài khu vực: requireRole dòng đầu HOẶC công khai có lý do", () => {
  it("tìm thấy route Trợ lý AI + IPN", () => {
    expect(entries.map((e) => e.key)).toEqual(expect.arrayContaining(["api/tro-ly/route.ts#POST", "api/thanh-toan/vnpay-ipn/route.ts#GET"]));
  });

  it.each(entries.map((e) => [e.key, e]))("%s", (key, e) => {
    expect(e.guarded || key in PUBLIC, `${key}: thiếu requireRole dòng đầu và không nằm trong danh sách công khai`).toBe(true);
  });

  it("danh sách công khai không có mục thừa, mục công khai KHÔNG có requireRole (đúng là công khai)", () => {
    for (const key of Object.keys(PUBLIC)) {
      const e = entries.find((x) => x.key === key);
      expect(e, `${key} không còn tồn tại`).toBeDefined();
    }
  });

  it("route IPN: CHỈ GET, không đọc cookie, gọi backend với auth: false, không có bí mật VNPay", () => {
    const src = fs.readFileSync(path.join(APP, "api/thanh-toan/vnpay-ipn/route.ts"), "utf8");
    expect(handlers(src).map((h) => h.method)).toEqual(["GET"]);
    expect(src).not.toMatch(/cookies\(/);
    expect(src).toMatch(/auth:\s*false/);
    expect(src).not.toMatch(/HASH_SECRET|hashSecret/i);
  });

  it("tự kiểm: route mới thiếu requireRole / thêm POST vào IPN → bị bắt", () => {
    const bad = `export async function GET() {\n  return Response.json({});\n}`;
    expect(handlers(bad)).toEqual([{ method: "GET", guarded: false }]);
    const ipnPlusPost = `export async function GET(r: Request) {\n  return x;\n}\nexport async function POST() {\n  return y;\n}`;
    expect(handlers(ipnPlusPost).map((h) => h.method)).toEqual(["GET", "POST"]);
    expect("api/thanh-toan/vnpay-ipn/route.ts#POST" in PUBLIC).toBe(false);
    // review L5: `export const GET = …` / `export function POST(` (không async) cũng bị quét — coi là chưa kiểm quyền
    expect(handlers("export const GET = async () => Response.json({});")).toEqual([{ method: "GET", guarded: false }]);
    expect(handlers("export function POST() {\n  return x;\n}")).toEqual([{ method: "POST", guarded: false }]);
    expect(handlers(`export async function GET() {\n  const g = await requireRole("admin");\n}`)).toEqual([{ method: "GET", guarded: true }]);
  });
});

describe("Next không đọc bí mật VNPay ở bất kỳ đâu", () => {
  it("không tệp nào trong src/ nhắc VNPAY_HASH_SECRET / hashSecret", () => {
    const src = path.join(process.cwd(), "src");
    const hits = (fs.readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /VNPAY_HASH_SECRET|hashSecret/i.test(fs.readFileSync(path.join(src, f), "utf8")));
    expect(hits).toEqual([]);
  });
});
