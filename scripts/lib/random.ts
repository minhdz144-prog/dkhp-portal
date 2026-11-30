/**
 * Bộ sinh số giả ngẫu nhiên CÓ HẠT GIỐNG (mulberry32) — dùng cho bộ sinh ca đối chiếu `export-rule-fixtures.ts`
 * (T6.06: seed đã chuyển sang Python `backend/app/seed/random.py`, cùng thuật toán — kiểm bằng `tests/test_seed.py`).
 * Gốc: seed chạy lại cho ra ĐÚNG dữ liệu cũ
 * (cùng tên, cùng điểm) → tài khoản demo, ảnh chụp báo cáo, số liệu kiểm thử luôn ổn định.
 */
export function createRandom(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
    /** phân phối chuẩn (Box–Muller) */
    normal: (mean: number, sd: number) => {
      const u = 1 - next();
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    shuffle: <T>(list: readonly T[]): T[] => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

export type Random = ReturnType<typeof createRandom>;
