import { requireRole } from "@/lib/auth-guard";
import { csvFileResponse, toCsv } from "@/lib/csv";
import { tuitionCsvRows } from "@/lib/tuition";
import { exportTuitionAccounts } from "@/server/services/tuition.service";
import { myTuitionQuerySchema } from "@/validations/tuition";

/**
 * GET /quan-tri/hoc-phi/cong-no.csv?hk= — Phòng Đào tạo tải công nợ học phí của 1 học kỳ (Gđ 14). Có họ tên SV + số tiền →
 * `private, no-store` (csvFileResponse); chống CSV injection ở `toCsv`; số tiền để số thô (Excel cộng được).
 */
export async function GET(req: Request) {
  const guard = await requireRole("admin");
  if (!guard.ok) return new Response(guard.error, { status: guard.code === "UNAUTHENTICATED" ? 401 : 403 });
  const { hk } = myTuitionQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const data = await exportTuitionAccounts(hk);
  if (!data || !data.semester || !data.published) {
    return new Response("Học kỳ không tồn tại hoặc chưa có đơn giá tín chỉ.", { status: 404 });
  }
  return csvFileResponse(toCsv(tuitionCsvRows(data.items, data.truncated)), `cong-no-hoc-phi-${data.semester.code}.csv`);
}
