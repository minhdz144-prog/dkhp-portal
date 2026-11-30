import { describe, expect, it } from "vitest";
import { AREA_NAV, findNavItem } from "@/components/features/shell/nav-config";

/** Tên trang trên header khu vực (v3, T7.02) lấy từ menu — mục đang xem theo đúng luật tô menu. */
describe("findNavItem — mục menu ứng với đường dẫn", () => {
  it("khớp đúng trang", () => {
    expect(findNavItem("student", "/sinh-vien/dang-ky-hoc-phan")?.label).toBe("Đăng ký học phần");
    expect(findNavItem("admin", "/quan-tri/nhat-ky")?.label).toBe("Nhật ký hệ thống");
  });

  it("trang chủ khu vực chỉ khớp chính nó (không nuốt mọi trang con)", () => {
    expect(findNavItem("student", "/sinh-vien")?.label).toBe("Tổng quan");
    expect(findNavItem("admin", "/quan-tri")?.label).toBe("Bảng điều khiển");
  });

  it("trang con → mục cha", () => {
    expect(findNavItem("lecturer", "/giang-vien/lop-hoc-phan/abc")?.label).toBe("Lớp học phần");
  });

  it("không khớp mục nào → null (header dùng tên khu vực)", () => {
    expect(findNavItem("student", "/sinh-vien/thong-bao-ca-nhan")).toBeNull();
    expect(findNavItem("student", "/quan-tri/hoc-phan")).toBeNull();
    expect(findNavItem("student", "")).toBeNull();
  });

  it("không nhầm tiền tố giống nhau (/hoc-phan ≠ /hoc-phan-xyz)", () => {
    expect(findNavItem("admin", "/quan-tri/hoc-phan-xyz")).toBeNull();
  });

  it("mọi mục menu đều tự tìm lại được chính nó", () => {
    for (const role of ["student", "lecturer", "admin"] as const) {
      for (const item of AREA_NAV[role].flatMap((g) => g.items)) {
        expect(findNavItem(role, item.href)?.href).toBe(item.href);
      }
    }
  });
});

describe("V6 Gđ 14 — mục Học phí", () => {
  it("SV và PĐT có mục Học phí, SV KHÔNG thêm vào bottom nav (5 cột đã đủ)", () => {
    const sv = findNavItem("student", "/sinh-vien/hoc-phi");
    expect(sv?.label).toBe("Học phí");
    expect(sv?.mobile).toBeUndefined();
    expect(AREA_NAV.student.flatMap((g) => g.items).filter((i) => i.mobile)).toHaveLength(5);
    expect(findNavItem("admin", "/quan-tri/hoc-phi")?.label).toBe("Công nợ học phí");
    const training = AREA_NAV.admin.find((g) => g.label === "Đào tạo")?.items.map((i) => i.href) ?? [];
    expect(training.indexOf("/quan-tri/hoc-phi")).toBe(training.indexOf("/quan-tri/dot-nguyen-vong") + 1);
  });
});
