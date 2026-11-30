import { apiSend } from "@/lib/api/server";

/**
 * IPN của VNPay (Gđ 14, P3) — ngoại lệ CÔNG KHAI DUY NHẤT trong `src/app/**\/route.ts` (khóa bằng `tests/unit/route-scan.test.ts`).
 *
 * VNPay gọi GET (không có phiên) → chuyển NGUYÊN chuỗi truy vấn tới backend bằng POST kèm khóa nội bộ (`auth: false`: không
 * đọc cookie). Backend kiểm chữ ký HMAC TRƯỚC mọi truy vấn DB; chỉ kết quả MANG CHỮ KÝ VNPay hợp lệ mới được ghi. Bí mật VNPay
 * KHÔNG có ở Next. Luôn HTTP 200 + `{"RspCode","Message"}`; backend lỗi / không tới được → `99` (VNPay tự gọi lại sau 5′).
 * Chi phí mỗi request rác = 1 lần gọi backend + 1 HMAC, không chạm DB (không đặt bộ đếm hạn mức ở đây — mỗi request sẽ thêm
 * 1 lệnh DB trên Atlas Free).
 */
const UNKNOWN = { RspCode: "99", Message: "Unknow error" } as const;

export async function GET(request: Request) {
  const query = new URL(request.url).search.slice(1);
  const res = await apiSend<{ RspCode: string; Message: string }>("POST", "/payments/vnpay/ipn", { query }, { auth: false });
  return Response.json(res.ok ? res.data : UNKNOWN, { status: 200, headers: { "Cache-Control": "no-store" } });
}
