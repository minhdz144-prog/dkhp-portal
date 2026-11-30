import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { PaymentReturn } from "@/components/features/tuition/payment-return";
import { requirePageUser } from "@/lib/auth-guard";

export const metadata: Metadata = { title: "Kết quả thanh toán" };

/**
 * TRANG TRẢ VỀ của VNPay (Gđ 14, P3) — `PAYMENT_RETURN_URL` trỏ tới đây. Thành phần client đọc NGUYÊN chuỗi truy vấn và gửi
 * máy chủ kiểm chữ ký (không tin tham số nào ở đây). Lệnh của SV khác → "Không tìm thấy giao dịch".
 */
export default async function PaymentReturnPage() {
  await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Receipt} title="Kết quả thanh toán" description="Ntt.site kiểm tra chữ ký của VNPay trước khi ghi nhận." />
        <PaymentReturn />
      </div>
    </PageTransition>
  );
}
