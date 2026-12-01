/**
 * KHỐI NGÀNH (Gđ 16, ADR G16-4) — dữ liệu TRÌNH BÀY của Ntt.site, KHÔNG phải dữ liệu của trường.
 *
 * Trang CTĐT nhóm 76 chương trình theo LĨNH VỰC ĐÀO TẠO cấp II = 3 chữ số đầu mã ngành, theo Danh mục thống kê ngành đào
 * tạo của giáo dục đại học (Thông tư 09/2022/TT-BGDĐT), rồi gộp các lĩnh vực gần nhau thành 8 khối cho dễ xem. Không gán
 * tay ngành → khoa: trường không công bố ánh xạ đó (0/76 chương trình có thông tin khoa).
 * Canh bởi `tests/unit/fields-of-study.test.ts` (phủ đủ dữ liệu, số chương trình mỗi khối).
 */
export type FieldGroupId = "kinh-doanh" | "cntt" | "ky-thuat" | "suc-khoe" | "nghe-thuat" | "xa-hoi" | "luat" | "du-lich";

export type FieldGroup = {
  id: FieldGroupId;
  name: string;
  /** Lĩnh vực cấp II (3 chữ số) + tên theo Thông tư 09/2022/TT-BGDĐT. */
  sectors: readonly { code: string; name: string }[];
};

/** Thứ tự hiển thị cố định (nhiều chương trình trước). */
export const FIELD_GROUPS: readonly FieldGroup[] = [
  { id: "kinh-doanh", name: "Kinh doanh – Quản lý", sectors: [{ code: "734", name: "Kinh doanh và quản lý" }] },
  {
    id: "cntt",
    name: "Máy tính – Công nghệ thông tin",
    sectors: [
      { code: "748", name: "Máy tính và công nghệ thông tin" },
      { code: "746", name: "Toán và thống kê" },
    ],
  },
  {
    id: "ky-thuat",
    name: "Kỹ thuật – Công nghệ",
    sectors: [
      { code: "751", name: "Công nghệ kỹ thuật" },
      { code: "752", name: "Kỹ thuật" },
      { code: "754", name: "Sản xuất và chế biến" },
      { code: "744", name: "Khoa học tự nhiên" },
      { code: "785", name: "Môi trường và bảo vệ môi trường" },
    ],
  },
  {
    id: "suc-khoe",
    name: "Sức khỏe – Khoa học sự sống",
    sectors: [
      { code: "772", name: "Sức khỏe" },
      { code: "742", name: "Khoa học sự sống" },
      { code: "764", name: "Thú y" },
    ],
  },
  {
    id: "nghe-thuat",
    name: "Nghệ thuật – Kiến trúc – Xây dựng",
    sectors: [
      { code: "721", name: "Nghệ thuật" },
      { code: "758", name: "Kiến trúc và xây dựng" },
    ],
  },
  {
    id: "xa-hoi",
    name: "Ngôn ngữ – Xã hội – Truyền thông",
    sectors: [
      { code: "722", name: "Nhân văn" },
      { code: "731", name: "Khoa học xã hội và hành vi" },
      { code: "732", name: "Báo chí và thông tin" },
      { code: "714", name: "Khoa học giáo dục và đào tạo giáo viên" },
    ],
  },
  { id: "luat", name: "Luật", sectors: [{ code: "738", name: "Pháp luật" }] },
  {
    id: "du-lich",
    name: "Du lịch – Khách sạn – Nhà hàng",
    sectors: [{ code: "781", name: "Du lịch, khách sạn, thể thao và dịch vụ cá nhân" }],
  },
];

const SECTOR_TO_GROUP = new Map<string, FieldGroupId>(FIELD_GROUPS.flatMap((g) => g.sectors.map((s) => [s.code, g.id] as const)));

/** Khối ngành của 1 mã ngành 7 chữ số (3 chữ số đầu = lĩnh vực cấp II). Mã lạ / sai dạng → null. */
export function fieldGroupOf(code: string): FieldGroupId | null {
  if (!/^\d{7}$/.test(code)) return null;
  return SECTOR_TO_GROUP.get(code.slice(0, 3)) ?? null;
}

/** Nhóm chương trình theo khối (thứ tự khối cố định, giữ thứ tự chương trình trong khối, bỏ khối rỗng; mã lạ → bỏ qua). */
export function groupPrograms<T extends { code: string }>(programs: readonly T[]): (FieldGroup & { programs: T[] })[] {
  return FIELD_GROUPS.map((g) => ({ ...g, programs: programs.filter((p) => fieldGroupOf(p.code) === g.id) })).filter((g) => g.programs.length > 0);
}
