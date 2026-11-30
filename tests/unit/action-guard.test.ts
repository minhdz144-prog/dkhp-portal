import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * LƯỚI AN TOÀN PHÂN QUYỀN cho SERVER ACTION (Gđ 13, red team RT12): `route-guard.test.ts` chỉ quét `route.ts`, `area-guard`
 * chỉ quét `page.tsx` → thêm action hủy lớp (không hoàn tác được) mà quên `requireRole` thì không test nào đỏ.
 * Mọi `export async function` trong `src/server/actions/*.ts` phải có câu lệnh ĐẦU `const guard = await requireRole(…)`,
 * trừ danh sách CÔNG KHAI có chủ đích dưới đây (đăng nhập / quên mật khẩu — người chưa đăng nhập phải gọi được).
 */

const ACTIONS = path.join(process.cwd(), "src", "server", "actions");
// thân hàm = dấu `{` CUỐI dòng tiêu đề (kiểu trả về `Promise<ServiceResult<{ id: string }>>` cũng có `{`)
const EXPORT = /export\s+async\s+function\s+(\w+)\b[^\n]*\{[ \t]*\r?\n/g;

const PUBLIC: Record<string, string> = {
  signInAction: "đăng nhập — chưa có phiên",
  signOutAction: "đăng xuất — xóa phiên đang có (không đọc/ghi dữ liệu nghiệp vụ)",
  changeInitialPasswordAction: "đổi mật khẩu lần đầu — người còn cờ bắt đổi bị requireRole từ chối; tự kiểm phiên bằng getCurrentUser",
  requestPasswordResetAction: "quên mật khẩu — chưa đăng nhập",
  confirmPasswordResetAction: "quên mật khẩu — chưa đăng nhập",
};

export function unguardedActions(source: string): string[] {
  const bad: string[] = [];
  for (const m of source.matchAll(EXPORT)) {
    const body = source.slice(m.index + m[0].length).replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, "");
    if (!/^const\s+guard\s*=\s*await\s+requireRole\(/.test(body)) bad.push(m[1]);
  }
  return bad;
}

const files = fs.readdirSync(ACTIONS).filter((f) => f.endsWith(".ts"));

describe("requireRole là câu lệnh đầu ở MỌI Server Action", () => {
  it("quét được các tệp action (gồm hủy lớp)", () => {
    expect(files).toContain("class-section.ts");
    const src = fs.readFileSync(path.join(ACTIONS, "class-section.ts"), "utf8");
    expect(src).toMatch(/export async function cancelClassSectionAction/);
    expect(src).toMatch(/export async function continueCancelAction/);
  });

  it.each(files)("%s", (file) => {
    const source = fs.readFileSync(path.join(ACTIONS, file), "utf8");
    const bad = unguardedActions(source).filter((name) => !(name in PUBLIC));
    expect(bad).toEqual([]);
  });

  it("không bỏ sót: mọi export của tệp action đều được quét (chữ ký 1 dòng, không `export const … = async`)", () => {
    for (const f of files) {
      const src = fs.readFileSync(path.join(ACTIONS, f), "utf8");
      const broad = (src.match(/export\s+async\s+function\s+\w+/g) ?? []).length;
      expect([...src.matchAll(EXPORT)].length, `${f}: chữ ký nhiều dòng → regex quét không thấy`).toBe(broad);
      expect(src, `${f}: export const … = async không được quét`).not.toMatch(/export\s+const\s+\w+\s*=\s*async/);
    }
  });

  it("danh sách công khai không có tên thừa (action đã xóa / đổi tên)", () => {
    const all = files.flatMap((f) => [...fs.readFileSync(path.join(ACTIONS, f), "utf8").matchAll(EXPORT)].map((m) => m[1]));
    for (const name of Object.keys(PUBLIC)) expect(all, name).toContain(name);
  });

  it("tự kiểm: thiếu kiểm tra / kiểm tra sau câu khác → bị bắt; ghi chú trước câu kiểm tra → không sao", () => {
    const ok = `export async function aAction(id: unknown): Promise<X> {\n  // ghi chú\n  const guard = await requireRole("admin");\n}`;
    const late = `export async function bAction(): Promise<X> {\n  const x = parse();\n  const guard = await requireRole("admin");\n}`;
    const none = `export async function cAction() {\n  return work();\n}`;
    expect(unguardedActions(ok)).toEqual([]);
    expect(unguardedActions(late)).toEqual(["bAction"]);
    expect(unguardedActions(none)).toEqual(["cAction"]);
  });
});
