import { requireRole } from "@/lib/auth-guard";
import { csvFileResponse } from "@/lib/csv";
import { getSectionRosterForAdmin, rosterToCsv } from "@/server/services/grade.service";

/** GET /quan-tri/lop-hoc-phan/[id]/danh-sach.csv — Phòng Đào tạo tải danh sách + điểm của bất kỳ lớp nào (T4.06). */
export async function GET(_req: Request, ctx: RouteContext<"/quan-tri/lop-hoc-phan/[id]/danh-sach.csv">) {
  const guard = await requireRole("admin");
  if (!guard.ok) return new Response(guard.error, { status: guard.code === "UNAUTHENTICATED" ? 401 : 403 });
  const { id } = await ctx.params;
  const roster = await getSectionRosterForAdmin(guard.data, id);
  if (!roster) return new Response("Không tìm thấy lớp học phần.", { status: 404 });
  return csvFileResponse(rosterToCsv(roster), `${roster.section.code}-danh-sach.csv`);
}
