"""Tên người Việt TỰ SINH (dữ liệu giả hoàn toàn — không dùng tên người thật).

Bản Python của `scripts/seed/names.ts` — giữ NGUYÊN thứ tự danh sách (bộ sinh số chọn theo chỉ số)."""

from app.seed.random import Random

HO = (
    "Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng", "Bùi", "Đỗ", "Hồ", "Ngô", "Dương",
    "Lý", "Trương", "Đinh", "Lâm", "Mai",
)  # fmt: skip
DEM_NAM = ("Văn", "Minh", "Quốc", "Đức", "Gia", "Hoàng", "Thành", "Hữu", "Tuấn", "Anh", "Công", "Nhật")
DEM_NU = ("Thị", "Ngọc", "Thu", "Minh", "Phương", "Thanh", "Mỹ", "Bảo", "Khánh", "Hoài", "Diệu", "Gia")
TEN_NAM = (
    "An", "Bảo", "Cường", "Dũng", "Duy", "Đạt", "Hải", "Hiếu", "Hoàng", "Huy", "Khang", "Khoa", "Kiên", "Long", "Lộc",
    "Minh", "Nam", "Nghĩa", "Phát", "Phúc", "Quân", "Sơn", "Tài", "Thắng", "Thịnh", "Toàn", "Trí", "Trung", "Tuấn",
    "Việt", "Vinh", "Vũ",
)  # fmt: skip
TEN_NU = (
    "Anh", "Châu", "Chi", "Diệp", "Giang", "Hà", "Hân", "Hằng", "Hiền", "Hoa", "Hương", "Lan", "Linh", "Mai", "My",
    "Ngân", "Nhi", "Nhung", "Oanh", "Phương", "Quỳnh", "Tâm", "Thảo", "Trâm", "Trang", "Uyên", "Vy", "Yến",
)  # fmt: skip


def vietnamese_name(rng: Random) -> str:
    female = rng.chance(0.5)
    return " ".join((rng.pick(HO), rng.pick(DEM_NU if female else DEM_NAM), rng.pick(TEN_NU if female else TEN_NAM)))
