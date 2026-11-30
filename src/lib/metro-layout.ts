/**
 * Dàn bố cục "bản đồ tuyến" CTĐT (T5.03) — hàm thuần, test ở tests/unit/graduation-plan.test.ts.
 * Mỗi học kỳ là 1 cột; học phần là ga; tiên quyết là đường nối từ cột trước sang cột sau.
 *
 * Giảm cắt chéo bằng heuristic BARYCENTER (Sugiyama): trong mỗi cột, xếp ga theo trung bình
 * vị trí hàng của các tiên quyết ở cột trước — đường nối đi gần như thẳng ngang, dễ đọc.
 */

export type MetroStationInput = { code: string; column: number; prerequisites: string[] };

export type MetroLayout = {
  columns: number[];
  width: number;
  height: number;
  stations: Record<string, { x: number; y: number; column: number; row: number }>;
  edges: { from: string; to: string; path: string }[];
};

// Tên ga đặt DƯỚI chấm ga (kiểu bản đồ tàu điện) → đường nối ngang không đè lên chữ
export const METRO = { colWidth: 124, rowHeight: 50, padX: 24, padTop: 60, padBottom: 30 } as const;

export function layoutMetro(stations: MetroStationInput[], columns: number[]): MetroLayout {
  const colIndex = new Map(columns.map((c, i) => [c, i]));
  const byColumn = new Map<number, MetroStationInput[]>(columns.map((c) => [c, []]));
  for (const s of stations) byColumn.get(s.column)?.push(s);

  const row = new Map<string, number>();
  for (const col of columns) {
    const list = byColumn.get(col)!;
    // barycenter: trung bình hàng của tiên quyết đã đặt (ở cột trước); không có → giữ thứ tự mã
    const bary = (s: MetroStationInput) => {
      const rows = s.prerequisites.map((p) => row.get(p)).filter((r): r is number => r !== undefined);
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.POSITIVE_INFINITY;
    };
    list.sort((a, b) => bary(a) - bary(b) || a.code.localeCompare(b.code));
    list.forEach((s, i) => row.set(s.code, i));
  }

  const maxRows = Math.max(1, ...columns.map((c) => byColumn.get(c)!.length));
  const pos: MetroLayout["stations"] = {};
  for (const s of stations) {
    const ci = colIndex.get(s.column);
    if (ci === undefined) continue;
    const r = row.get(s.code)!;
    pos[s.code] = { x: METRO.padX + ci * METRO.colWidth, y: METRO.padTop + r * METRO.rowHeight, column: s.column, row: r };
  }

  const edges: MetroLayout["edges"] = [];
  for (const s of stations) {
    const to = pos[s.code];
    if (!to) continue;
    for (const p of s.prerequisites) {
      const from = pos[p];
      if (!from || from.x >= to.x) continue; // chỉ vẽ cạnh đi tới cột sau
      // đường cong chữ S kiểu bản đồ tàu: ngang → uốn → ngang
      const mid = (from.x + to.x) / 2;
      edges.push({ from: p, to: s.code, path: `M ${from.x} ${from.y} C ${mid} ${from.y}, ${mid} ${to.y}, ${to.x} ${to.y}` });
    }
  }

  return {
    columns,
    width: METRO.padX * 2 + (columns.length - 1) * METRO.colWidth + 110,
    height: METRO.padTop + (maxRows - 1) * METRO.rowHeight + METRO.padBottom + 16,
    stations: pos,
    edges,
  };
}
