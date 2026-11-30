import { describe, expect, it } from "vitest";
import { DEFAULT_HINTS_STATE, HINTS_KEY, HINTS_OFF_STATE, markSeen, parseHints, serializeHints } from "@/lib/guide/hints-storage";

/** Gợi ý lần đầu (Giai đoạn 8): 1 khóa localStorage, 1 lược đồ — red team RT5. */
describe("hints-storage — trạng thái gợi ý lần đầu", () => {
  it("1 khóa duy nhất", () => {
    expect(HINTS_KEY).toBe("ntt.hints");
  });

  it.each([null, undefined, "", "rác", "1", '{"v":9,"off":true}', "[]", "null", '{"v":1,"seen":"x","off":"true"}'])(
    "giá trị lạ %j → mặc định (chưa xem, đang bật)",
    (raw) => {
      const state = parseHints(raw);
      expect(state.v).toBe(1);
      expect(state.off).toBe(false);
      expect(state.seen).toEqual([]);
    },
  );

  it("trạng thái TẮT ghi rồi đọc lại vẫn là tắt (E2E cũ + video quay dựa vào điều này)", () => {
    expect(parseHints(serializeHints(HINTS_OFF_STATE)).off).toBe(true);
    // KHÔNG ghi "1" như cờ cũ — "1" đọc ra là trạng thái mặc định (bật)
    expect(parseHints("1").off).toBe(false);
  });

  it("seen bỏ màn lạ + không trùng", () => {
    const state = parseHints(JSON.stringify({ v: 1, seen: ["thoi-khoa-bieu", "khong-co", "thoi-khoa-bieu", 3], off: false }));
    expect(state.seen).toEqual(["thoi-khoa-bieu"]);
  });

  it("markSeen thêm 1 lần, không đổi off, không sửa đối tượng cũ", () => {
    const a = parseHints(null);
    const b = markSeen(a, "dang-ky-hoc-phan");
    const c = markSeen(b, "dang-ky-hoc-phan");
    expect(b.seen).toEqual(["dang-ky-hoc-phan"]);
    expect(c).toBe(b);
    expect(a.seen).toEqual([]);
    expect(markSeen(HINTS_OFF_STATE, "nhap-diem").off).toBe(true);
  });

  it("hằng mặc định không bị sửa qua parseHints", () => {
    parseHints(null).seen.push("dot-dang-ky");
    expect(DEFAULT_HINTS_STATE.seen).toEqual([]);
  });
});
