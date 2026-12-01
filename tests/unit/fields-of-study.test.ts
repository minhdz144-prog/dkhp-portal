import { describe, expect, it } from "vitest";
import { FIELD_GROUPS, fieldGroupOf, groupPrograms } from "@/lib/fields-of-study";
import { FIELD_GROUP_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";
import programsData from "../../data/ntt/programs.json";

const programs = programsData.programs;

/**
 * KHỐI NGÀNH (Gđ 16, T16.04 — ADR G16-4): 76 chương trình (dữ liệu khóa 2025) nhóm theo lĩnh vực cấp II = 3 chữ số đầu mã
 * ngành (Thông tư 09/2022/TT-BGDĐT) → 8 khối. Số chương trình mỗi khối KHÓA theo dữ liệu hiện tại: crawl lại mà đổi → sửa
 * có chủ đích.
 */
describe("khối ngành theo mã ngành", () => {
  it("mọi chương trình trong data/ntt/programs.json thuộc đúng 1 khối (không mã lạ)", () => {
    for (const p of programs) expect(fieldGroupOf(p.code), `${p.code} ${p.name}`).not.toBeNull();
  });

  it("số chương trình mỗi khối = 14/8/17/13/9/8/3/4 (tổng 76)", () => {
    const groups = groupPrograms(programs);
    expect(groups.map((g) => [g.id, g.programs.length])).toEqual([
      ["kinh-doanh", 14],
      ["cntt", 8],
      ["ky-thuat", 17],
      ["suc-khoe", 13],
      ["nghe-thuat", 9],
      ["xa-hoi", 8],
      ["luat", 3],
      ["du-lich", 4],
    ]);
    expect(groups.reduce((s, g) => s + g.programs.length, 0)).toBe(programs.length);
  });

  it("ví dụ: 7480103 → cntt, 7720201 → suc-khoe, 7380101 → luat; mã lạ / sai dạng → null", () => {
    expect(fieldGroupOf("7480103")).toBe("cntt");
    expect(fieldGroupOf("7720201")).toBe("suc-khoe");
    expect(fieldGroupOf("7380101")).toBe("luat");
    expect(fieldGroupOf("7999999")).toBeNull();
    expect(fieldGroupOf("748")).toBeNull();
    expect(fieldGroupOf("")).toBeNull();
  });

  it("8 khối thứ tự cố định, id không trùng, lĩnh vực cấp II không thuộc 2 khối; mỗi khối có ảnh", () => {
    expect(FIELD_GROUPS.map((g) => g.id)).toEqual(["kinh-doanh", "cntt", "ky-thuat", "suc-khoe", "nghe-thuat", "xa-hoi", "luat", "du-lich"]);
    const sectors = FIELD_GROUPS.flatMap((g) => g.sectors.map((s) => s.code));
    expect(new Set(sectors).size).toBe(sectors.length);
    for (const s of sectors) expect(s).toMatch(/^7\d{2}$/);
    for (const g of FIELD_GROUPS) expect(PUBLIC_IMAGES[FIELD_GROUP_IMAGE[g.id]], g.id).toBeDefined();
  });

  it("nhóm giữ nguyên thứ tự chương trình trong từng khối, bỏ khối rỗng", () => {
    const groups = groupPrograms([
      { code: "7480201", name: "CNTT" },
      { code: "7340101", name: "QTKD" },
      { code: "7480103", name: "KTPM" },
    ]);
    expect(groups.map((g) => [g.id, g.programs.map((p) => p.name)])).toEqual([
      ["kinh-doanh", ["QTKD"]],
      ["cntt", ["CNTT", "KTPM"]],
    ]);
  });
});
