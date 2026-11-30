import { describe, expect, it } from "vitest";
import { areaOfPath, isRole, safeRedirectPath } from "@/lib/roles";

describe("vai trò & khu vực", () => {
  it("areaOfPath nhận đúng khu vực theo tiền tố, không nhầm tiền tố giống nhau", () => {
    expect(areaOfPath("/sinh-vien")).toBe("student");
    expect(areaOfPath("/sinh-vien/dang-ky-hoc-phan")).toBe("student");
    expect(areaOfPath("/quan-tri/hoc-phan")).toBe("admin");
    expect(areaOfPath("/giang-vien")).toBe("lecturer");
    expect(areaOfPath("/sinh-vien-dang-nhap")).toBeNull();
    expect(areaOfPath("/thong-bao")).toBeNull();
  });

  it("isRole chỉ nhận 3 vai trò hợp lệ", () => {
    expect(isRole("admin")).toBe(true);
    expect(isRole("superadmin")).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe("safeRedirectPath — chống open redirect", () => {
  it("hợp lệ: đường dẫn nội bộ đúng khu vực hoặc trang công khai", () => {
    expect(safeRedirectPath("/sinh-vien/thoi-khoa-bieu", "student")).toBe("/sinh-vien/thoi-khoa-bieu");
    expect(safeRedirectPath("/thong-bao?trang=2", "student")).toBe("/thong-bao?trang=2");
  });

  it("vi phạm: URL ngoài, protocol-relative, backslash → về trang chủ vai trò", () => {
    expect(safeRedirectPath("https://evil.example", "student")).toBe("/sinh-vien");
    expect(safeRedirectPath("//evil.example", "student")).toBe("/sinh-vien");
    expect(safeRedirectPath("/\\evil.example", "student")).toBe("/sinh-vien");
  });

  it("vi phạm: ký tự điều khiển (trình duyệt bỏ tab → '//evil.example') → về trang chủ vai trò", () => {
    expect(safeRedirectPath("/\t/evil.example", "student")).toBe("/sinh-vien");
    expect(safeRedirectPath("/\n/evil.example", "student")).toBe("/sinh-vien");
    expect(safeRedirectPath("/sinh-vien\r\n", "student")).toBe("/sinh-vien");
  });

  it("vi phạm: khu vực của vai trò khác → về trang chủ vai trò", () => {
    expect(safeRedirectPath("/quan-tri", "student")).toBe("/sinh-vien");
  });

  it("biên: rỗng/null → trang chủ vai trò", () => {
    expect(safeRedirectPath(null, "lecturer")).toBe("/giang-vien");
    expect(safeRedirectPath("", "admin")).toBe("/quan-tri");
  });
});
