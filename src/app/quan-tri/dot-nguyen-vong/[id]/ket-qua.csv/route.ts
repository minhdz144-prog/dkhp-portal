import { requireRole } from "@/lib/auth-guard";
import { csvFileResponse, toCsv, type CsvCell } from "@/lib/csv";
import { getPreferencePeriodDetail, listAllocationResults } from "@/server/services/allocation.service";

const APPLY: Record<string, string> = { applied: "Đã ghi", pending: "Chưa ghi", stopped: "Đã dừng" };

/**
 * GET /quan-tri/dot-nguyen-vong/[id]/ket-qua.csv — Phòng Đào tạo tải kết quả phân bổ (Gđ 12). Có họ tên SV → `private, no-store`
 * (csvFileResponse); chỉ có khi lần chạy đã ghi xong / đã dừng (backend không trả bảng từng SV trước đó). Chống CSV injection ở `toCsv`.
 */
export async function GET(_req: Request, ctx: RouteContext<"/quan-tri/dot-nguyen-vong/[id]/ket-qua.csv">) {
  const guard = await requireRole("admin");
  if (!guard.ok) return new Response(guard.error, { status: guard.code === "UNAUTHENTICATED" ? 401 : 403 });
  const { id } = await ctx.params;
  const d = await getPreferencePeriodDetail(id);
  const run = d?.run;
  if (!d || !run || (run.status !== "applied" && run.status !== "stopped")) {
    return new Response("Chưa có kết quả phân bổ cho đợt này.", { status: 404 });
  }
  const rows: CsvCell[][] = [["Lượt", "Mã SV", "Họ tên", "Nhóm", "Học phần nhận (mã lớp)", "Học phần không nhận (lý do)", "Ghi kết quả"]];
  for (let page = 1; page <= 200; page++) {
    const data = await listAllocationResults(run.id, { page, pageSize: 200, q: "", outcome: "" });
    if (!data) break;
    for (const r of data.items) {
      rows.push([
        r.position,
        r.studentCode,
        r.fullName,
        r.tier === 0 ? "Cả đợt" : `Khóa ${r.tier}`,
        r.picks.map((p) => `${p.courseCode} (${p.sectionCode})${p.outcome === "failed" ? ` — không ghi được: ${p.message ?? ""}` : ""}`).join("; "),
        r.unassigned.map((u) => `${u.courseCode}: ${u.message}`).join("; "),
        APPLY[r.applyStatus ?? ""] ?? "",
      ]);
    }
    if (page >= data.pageCount) break;
  }
  return csvFileResponse(toCsv(rows), `ket-qua-nguyen-vong-${d.semester?.code ?? "dot"}.csv`);
}
