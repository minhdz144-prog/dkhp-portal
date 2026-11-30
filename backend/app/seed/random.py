"""Bộ sinh số giả ngẫu nhiên CÓ HẠT GIỐNG (mulberry32) — bản Python của `scripts/seed/random.ts`.

Phải ra ĐÚNG chuỗi số như bản JS → seed Python tạo đúng dữ liệu demo cũ (cùng tên, cùng điểm, cùng lớp).
JS làm phép toán bit trên số nguyên 32 bit: `>>> 0` = ép về không dấu, `Math.imul` = nhân lấy 32 bit thấp,
`^`/`|` ép về có dấu. Ở đây mọi giá trị giữ dạng KHÔNG DẤU (`& 0xFFFFFFFF`) — đồng dư modulo 2^32 nên kết quả bit
giống hệt. Kiểm chứng: `tests/test_seed.py` so 3 hạt giống với chuỗi số do chính code TS sinh ra.
"""

import math
from collections.abc import Sequence

MASK = 0xFFFFFFFF


def imul(a: int, b: int) -> int:
    """`Math.imul` (32 bit thấp của tích) — trả dạng không dấu."""
    return ((a & MASK) * (b & MASK)) & MASK


class Random:
    def __init__(self, seed: int) -> None:
        self._a = seed & MASK

    def next(self) -> float:
        self._a = (self._a + 0x6D2B79F5) & MASK
        t = self._a
        t = imul(t ^ (t >> 15), t | 1)
        t = (t ^ ((t + imul(t ^ (t >> 7), t | 61)) & MASK)) & MASK
        return ((t ^ (t >> 14)) & MASK) / 4294967296

    def int(self, lo: int, hi: int) -> int:
        return lo + math.floor(self.next() * (hi - lo + 1))

    def pick[T](self, items: Sequence[T]) -> T:
        return items[math.floor(self.next() * len(items))]

    def chance(self, p: float) -> bool:
        return self.next() < p

    def normal(self, mean: float, sd: float) -> float:
        """Phân phối chuẩn (Box–Muller) — cùng thứ tự phép tính như bản JS."""
        u = 1 - self.next()
        v = self.next()
        return mean + sd * math.sqrt(-2 * math.log(u)) * math.cos(2 * math.pi * v)

    def shuffle[T](self, items: Sequence[T]) -> list[T]:
        out = list(items)
        for i in range(len(out) - 1, 0, -1):
            j = math.floor(self.next() * (i + 1))
            out[i], out[j] = out[j], out[i]
        return out
