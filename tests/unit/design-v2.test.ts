import { describe, expect, it } from "vitest";
import { formatLongDateVN } from "@/lib/datetime";
import { categoryLine, extractDocNumber } from "@/lib/news-cover";
import { describeRoute, stationStates, timelinePosition, type RouteStation } from "@/lib/route";

describe("tuyến – ga (stationStates)", () => {
  it("ga trước vị trí hiện tại là đã qua, sau là sắp tới", () => {
    expect(stationStates(4, 2)).toEqual(["done", "done", "current", "next"]);
  });
  it("chưa lên tuyến / đã đi hết tuyến", () => {
    expect(stationStates(3, null)).toEqual(["next", "next", "next"]);
    expect(stationStates(3, 3)).toEqual(["done", "done", "done"]);
  });
  it("ga bị chặn chỉ áp lên ga phía trước, không đè ga đã qua hay hiện tại", () => {
    expect(stationStates(5, 2, [0, 2, 4])).toEqual(["done", "done", "current", "next", "blocked"]);
  });
  it("số ga âm/0 → rỗng", () => {
    expect(stationStates(0, 0)).toEqual([]);
    expect(stationStates(-2, 0)).toEqual([]);
  });
});

describe("mô tả tuyến cho trình đọc màn hình", () => {
  it("đếm ga đã qua, ga hiện tại, ga kế", () => {
    const labels = ["HK1", "HK2", "HK3"];
    const st: RouteStation[] = stationStates(3, 1).map((state, i) => ({ key: labels[i], label: labels[i], state }));
    expect(describeRoute(st)).toBe("Đã qua 1/3 ga. Đang ở: HK2. Ga tiếp theo: HK3.");
  });
});

describe("vị trí hôm nay trên dòng thời gian", () => {
  const pts = [new Date("2026-11-01T00:00:00Z"), new Date("2026-11-11T00:00:00Z"), new Date("2026-11-21T00:00:00Z")];
  it("trước mốc đầu", () => expect(timelinePosition(pts, new Date("2026-10-30T00:00:00Z"))).toEqual({ passed: -1, fraction: 0 }));
  it("giữa đoạn 1", () => expect(timelinePosition(pts, new Date("2026-11-06T00:00:00Z"))).toEqual({ passed: 0, fraction: 0.5 }));
  it("đúng mốc 2", () => expect(timelinePosition(pts, new Date("2026-11-11T00:00:00Z"))).toEqual({ passed: 1, fraction: 0 }));
  it("sau mốc cuối", () => expect(timelinePosition(pts, new Date("2026-12-01T00:00:00Z"))).toEqual({ passed: 2, fraction: 0 }));
});

describe("ảnh bìa chữ cho tin", () => {
  it("lấy số hiệu văn bản", () => {
    expect(extractDocNumber("Nhà trường ban hành thông báo số 357/TB-NTT ngày 04/11/2026 về việc…")).toBe("357/TB-NTT");
    expect(extractDocNumber("Quyết định số 12/QĐ-ĐHNTT-ĐT ngày…")).toBe("12/QĐ-ĐHNTT-ĐT");
  });
  it("không có số hiệu → null", () => {
    expect(extractDocNumber("Về lịch làm việc ngày 29/10/2026")).toBeNull();
    expect(extractDocNumber(null)).toBeNull();
  });
  it("chuyên mục lạ → màu tuyến mặc định", () => {
    expect(categoryLine("tot-nghiep")).toBe(2);
    expect(categoryLine("khong-co")).toBe(1);
  });
});

describe("dòng ngày kiểu đầu báo (giờ VN)", () => {
  it("thứ theo ngày Việt Nam, không theo UTC", () => {
    // 17:30 UTC ngày 09/11 = 00:30 ngày 10/11 giờ VN (Thứ Ba)
    expect(formatLongDateVN(new Date("2026-11-09T17:30:00Z"))).toBe("Thứ Ba, 10/11/2026");
    expect(formatLongDateVN(new Date("2026-11-15T03:00:00Z"))).toBe("Chủ nhật, 15/11/2026");
  });
});
