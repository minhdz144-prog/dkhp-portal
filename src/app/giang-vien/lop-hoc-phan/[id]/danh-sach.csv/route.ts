import { requireRole } from "@/lib/auth-guard";
import { csvFileResponse } from "@/lib/csv";
import { getSectionRoster, rosterToCsv } from "@/server/services/grade.service";

/**
 * GET /giang-vien/lop-hoc-phan/[id]/danh-sach.csv — danh sách lớp + điểm (T4.06).
 * requireRole dòng đầu + phân quyền THEO LỚP trong getSectionRoster: lớp của GV khác → 404 như không tồn tại (chống IDOR).
 */
export async function GET(_req: Request, ctx: RouteContext<"/giang-vien/lop-hoc-phan/[id]/danh-sach.csv">) {
  const guard = await requireRole("lecturer");
  if (!guard.ok) return new Response(guard.error, { status: guard.code === "UNAUTHENTICATED" ? 401 : 403 });
  const { id } = await ctx.params;
  const roster = await getSectionRoster(guard.data, id);
  if (!roster) return new Response("Không tìm thấy lớp học phần.", { status: 404 });
  return csvFileResponse(rosterToCsv(roster), `${roster.section.code}-danh-sach.csv`);
}
