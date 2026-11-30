import { describe, expect, it } from "vitest";
import { routeWindow } from "@/lib/route";

/** Cửa sổ ga quanh ga hiện tại (T7.04) — điện thoại chỉ hiện 3 ga thay vì cả tuyến 8 ga. */
const eight = ["HK1", "HK2", "HK3", "HK4", "HK5", "HK6", "HK7", "HK8"];

describe("routeWindow", () => {
  it("giữa tuyến: ga hiện tại nằm giữa cửa sổ", () => {
    // đang ở HK6 (chỉ số 5) → HK5, HK6, HK7
    expect(routeWindow(eight, 5)).toEqual({ items: ["HK5", "HK6", "HK7"], start: 4, hiddenBefore: 4, hiddenAfter: 1 });
  });

  it("ga đầu / ga cuối: cửa sổ không tràn ra ngoài tuyến", () => {
    expect(routeWindow(eight, 0)).toMatchObject({ items: ["HK1", "HK2", "HK3"], hiddenBefore: 0, hiddenAfter: 5 });
    expect(routeWindow(eight, 7)).toMatchObject({ items: ["HK6", "HK7", "HK8"], hiddenBefore: 5, hiddenAfter: 0 });
  });

  it("chưa lên tuyến (null) → 3 ga đầu; đã đi hết (≥ số ga) → 3 ga cuối", () => {
    expect(routeWindow(eight, null).items).toEqual(["HK1", "HK2", "HK3"]);
    expect(routeWindow(eight, 8).items).toEqual(["HK6", "HK7", "HK8"]);
  });

  it("cửa sổ ≥ số ga → cả tuyến; tuyến rỗng → rỗng", () => {
    expect(routeWindow(["A", "B"], 1)).toEqual({ items: ["A", "B"], start: 0, hiddenBefore: 0, hiddenAfter: 0 });
    expect(routeWindow([], null)).toEqual({ items: [], start: 0, hiddenBefore: 0, hiddenAfter: 0 });
  });

  it("cỡ cửa sổ tùy chọn", () => {
    expect(routeWindow(eight, 3, 5)).toMatchObject({ items: ["HK2", "HK3", "HK4", "HK5", "HK6"], hiddenBefore: 1, hiddenAfter: 2 });
  });
});
