import type { Random } from "./random";

/** Tên người Việt TỰ SINH (dữ liệu giả hoàn toàn — không dùng tên người thật). */
const HO = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng", "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý", "Trương", "Đinh", "Lâm", "Mai"];
const DEM_NAM = ["Văn", "Minh", "Quốc", "Đức", "Gia", "Hoàng", "Thành", "Hữu", "Tuấn", "Anh", "Công", "Nhật"];
const DEM_NU = ["Thị", "Ngọc", "Thu", "Minh", "Phương", "Thanh", "Mỹ", "Bảo", "Khánh", "Hoài", "Diệu", "Gia"];
const TEN_NAM = ["An", "Bảo", "Cường", "Dũng", "Duy", "Đạt", "Hải", "Hiếu", "Hoàng", "Huy", "Khang", "Khoa", "Kiên", "Long", "Lộc", "Minh", "Nam", "Nghĩa", "Phát", "Phúc", "Quân", "Sơn", "Tài", "Thắng", "Thịnh", "Toàn", "Trí", "Trung", "Tuấn", "Việt", "Vinh", "Vũ"];
const TEN_NU = ["Anh", "Châu", "Chi", "Diệp", "Giang", "Hà", "Hân", "Hằng", "Hiền", "Hoa", "Hương", "Lan", "Linh", "Mai", "My", "Ngân", "Nhi", "Nhung", "Oanh", "Phương", "Quỳnh", "Tâm", "Thảo", "Trâm", "Trang", "Uyên", "Vy", "Yến"];

export function vietnameseName(rng: Random): string {
  const female = rng.chance(0.5);
  return [rng.pick(HO), rng.pick(female ? DEM_NU : DEM_NAM), rng.pick(female ? TEN_NU : TEN_NAM)].join(" ");
}
