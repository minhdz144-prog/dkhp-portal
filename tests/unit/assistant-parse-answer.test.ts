import { describe, expect, it } from "vitest";

import { HIDDEN, INTERNAL_LINK, parseAnswer, type Block, type Inline } from "@/lib/assistant/parse-answer";

function inlines(blocks: Block[]): Inline[] {
  return blocks.flatMap((b) => (b.type === "p" ? b.inlines : b.items.flat()));
}
const text = (blocks: Block[]) => inlines(blocks).map((i) => i.text).join("");
const links = (blocks: Block[]) => inlines(blocks).filter((i) => i.type === "link");

/** Hiển thị AN TOÀN không thư viện markdown (red team #9): chỉ đoạn, danh sách, đậm, liên kết NỘI BỘ; còn lại là chữ. */
describe("parseAnswer", () => {
  it.each([
    ["[x](javascript:alert(1))", "javascript:"],
    ["[x](data:text/html;base64,PHNjcmlwdD4=)", "data:"],
    ["[a](//evil.example/x)", "evil.example"],
    ["[bấm](https://evil.example)", "evil.example"],
    ["![x](https://evil.example/a.png)", "evil.example"],
    ['<img src="x" onerror="fetch(1)">', "onerror"],
    ["<script>alert(1)</script>", "<script"],
    ["xem https://evil.example/a nhé", "evil.example"],
    ["vào www.evil.example nhé", "evil.example"],
    ["Email a@b.com", "a@b.com"],
    ["Gọi 0901 234 567", "0901 234 567"],
    ["Gọi 0901234567", "0901234567"],
  ])("%s → không liên kết ngoài, không nội dung nguy hiểm", (raw, bad) => {
    const blocks = parseAnswer(raw);
    expect(text(blocks)).not.toContain(bad);
    expect(links(blocks)).toEqual([]);
  });

  it("email / SĐT → [đã ẩn]", () => {
    expect(text(parseAnswer("Gọi 0901234567 hoặc a@b.com"))).toBe(`Gọi ${HIDDEN} hoặc ${HIDDEN}`);
  });

  it("liên kết nội bộ trong allowlist → link", () => {
    for (const href of ["/sinh-vien/chuong-trinh", "/thong-bao/bai/lich-dang-ky", "/thong-bao", "/huong-dan#hang-cho", "/quyen-rieng-tu#tro-ly-ai", "/dieu-khoan#dang-ky-hoc-phan"]) {
      expect(links(parseAnswer(`[mở](${href})`))).toEqual([{ type: "link", text: "mở", href }]);
    }
  });

  it.each(["/sinh-vien/../quan-tri", "/quan-tri/nguoi-dung", "/sinh-vien/dang-ky-hoc-phan?x=1", "/api/tro-ly", "/thong-bao/bai/a/b"])(
    "đường dẫn ngoài allowlist %s → chỉ còn chữ",
    (href) => {
      const blocks = parseAnswer(`[mở](${href})`);
      expect(links(blocks)).toEqual([]);
      expect(text(blocks)).toBe("mở");
    },
  );

  it("đậm, danh sách gạch đầu dòng / chấm / số, đoạn", () => {
    const blocks = parseAnswer("Bạn còn thiếu **37 tín chỉ**.\n\n- Một\n• Hai\n\n1. Ba\n2. Bốn");
    expect(blocks.map((b) => b.type)).toEqual(["p", "ul", "ol"]);
    expect(blocks[0]).toEqual({ type: "p", inlines: [{ type: "text", text: "Bạn còn thiếu " }, { type: "strong", text: "37 tín chỉ" }, { type: "text", text: "." }] });
    expect(blocks[1].type === "ul" && blocks[1].items.map((i) => i[0].text)).toEqual(["Một", "Hai"]);
    expect(blocks[2].type === "ol" && blocks[2].items.length).toBe(2);
  });

  it("markdown cắt giữa luồng: ** chưa đóng, [chữ]( chưa đóng → vẫn là chữ, không lỗi", () => {
    expect(text(parseAnswer("Bạn còn **37 tín"))).toBe("Bạn còn **37 tín");
    expect(links(parseAnswer("Xem [bản đồ](/sinh-vien/chu"))).toEqual([]);
  });

  it("bảng / code hiện như chữ", () => {
    expect(text(parseAnswer("| a | b |\n|---|---|"))).toContain("| a | b |");
    expect(text(parseAnswer("`code`"))).toBe("`code`");
  });

  it("chuỗi rỗng → không khối nào", () => {
    expect(parseAnswer("")).toEqual([]);
    expect(parseAnswer("  \n\n ")).toEqual([]);
  });

  it("allowlist khớp toàn chuỗi", () => {
    expect(INTERNAL_LINK.test("/sinh-vien/ket-qua")).toBe(true);
    expect(INTERNAL_LINK.test("/sinh-vien/ket-qua/../../x")).toBe(false);
  });
});

describe("bộ ca DÙNG CHUNG với backend (backend/tests/assistant/fixtures/sanitize-vectors.json)", async () => {
  const { readFileSync } = await import("node:fs");
  const vectors = JSON.parse(readFileSync("backend/tests/assistant/fixtures/sanitize-vectors.json", "utf8")) as {
    forbid: { in: string; forbid: string[] }[];
    keep: string[];
  };
  it.each(vectors.forbid.map((c) => [c.in, c.forbid] as const))("%j", (raw, forbid) => {
    const blocks = parseAnswer(raw);
    for (const bad of forbid) expect(text(blocks)).not.toContain(bad);
    expect(links(blocks).every((l) => INTERNAL_LINK.test(l.href))).toBe(true);
  });
  it.each(vectors.keep)("giữ nguyên: %s", (raw) => {
    const shown = text(parseAnswer(raw)).replace(/\s+/g, " ");
    const plain = raw.replace(/\*\*/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
    expect(shown).toBe(plain);
  });
});
