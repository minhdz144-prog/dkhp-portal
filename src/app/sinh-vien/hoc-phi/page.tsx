import { CalendarSearch, Receipt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { PayPanel } from "@/components/features/tuition/pay-panel";
import { PaymentHistory } from "@/components/features/tuition/payment-history";
import { PrintButton } from "@/components/features/tuition/print-button";
import { OFFICIAL_TUITION_NOTICE, TuitionStatement } from "@/components/features/tuition/tuition-statement";
import { Button } from "@/components/ui/button";
import { requirePageUser } from "@/lib/auth-guard";
import { getMyTuition, type MyTuition } from "@/server/services/tuition.service";
import { myTuitionQuerySchema } from "@/validations/tuition";

export const metadata: Metadata = { title: "Học phí" };

const WRAP = "mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6";

/**
 * HỌC PHÍ CỦA TÔI (Gđ 14, P2 — chỉ đọc; P3 — thanh toán VNPay sandbox + lịch sử giao dịch). Phiếu báo tạm tính theo các lớp đang đăng ký: tín chỉ lúc đăng ký × đơn giá học kỳ,
 * tính ở MÁY CHỦ theo phiên (không nhận mã SV). Học kỳ chưa công bố đơn giá / không có gì phải nộp → trạng thái rỗng.
 */
export default async function MyTuitionPage({ searchParams }: PageProps<"/sinh-vien/hoc-phi">) {
  await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const query = myTuitionQuerySchema.parse(await searchParams);
  const data = await getMyTuition(query.hk);

  if (!data) {
    return (
      <PageTransition>
        <div className={WRAP}>
          <PageHeader icon={Receipt} title="Học phí" />
          <EmptyState
            icon={CalendarSearch}
            title="Không tìm thấy học kỳ"
            description="Học kỳ bạn chọn không tồn tại."
            action={<Button variant="outline" render={<Link href="/sinh-vien/hoc-phi" />}>Xem học kỳ mặc định</Button>}
          />
        </div>
      </PageTransition>
    );
  }

  const { semester, ledger } = data;
  // rỗng chỉ khi KHÔNG có gì để xem: không phải thu, không thu, không hoàn VÀ không có giao dịch nào (lệnh chờ / lịch sử — review L3)
  const empty = ledger.due === 0 && ledger.paid === 0 && ledger.refunded === 0 && data.payments.length === 0;
  const showStatement = data.published && semester !== null && !empty;

  return (
    <PageTransition>
      <div className={WRAP}>
        <PageHeader icon={Receipt}
          title="Học phí"
          description="Phiếu báo học phí tạm tính theo các lớp bạn đang đăng ký."
          actions={showStatement ? <PrintButton /> : undefined}
        />
        <SemesterPicker data={data} />
        {!data.published || semester === null ? (
          <EmptyState
            icon={Receipt}
            title={semester ? `${semester.name} chưa công bố học phí` : "Chưa có học kỳ nào công bố học phí"}
            description="Phòng Đào tạo chưa đặt đơn giá tín chỉ cho học kỳ này. Mức thu chính thức theo thông báo học phí của Nhà trường."
            action={<Button variant="outline" render={<Link href={OFFICIAL_TUITION_NOTICE} />}>Xem thông báo học phí</Button>}
          />
        ) : empty ? (
          <EmptyState
            icon={Receipt}
            title="Không có khoản học phí nào phải nộp"
            description={
              data.items.length === 0
                ? `Bạn chưa đăng ký lớp nào trong ${semester.name}. Học phí tạm tính hiện ngay khi bạn chọn lớp ở trang Đăng ký học phần.`
                : `${semester.name} không thu học phí theo tín chỉ (đơn giá 0 đ).`
            }
            action={<Button variant="outline" render={<Link href="/sinh-vien/dang-ky-hoc-phan" />}>Đến trang Đăng ký học phần</Button>}
          />
        ) : (
          <>
            <PayPanel semesterId={semester.id} semesterName={semester.name} balance={ledger.balance} payment={data.payment} />
            <TuitionStatement data={{ ...data, semester }} />
            <PaymentHistory payments={data.payments} refunds={data.refunds} />
          </>
        )}
      </div>
    </PageTransition>
  );
}

/** Form GET thuần (chạy cả khi chưa tải JS) — chỉ hiện khi có > 1 học kỳ đã công bố học phí. */
function SemesterPicker({ data }: { data: MyTuition }) {
  const current = data.semester;
  const options = current && !data.semesters.some((s) => s.id === current.id) ? [current, ...data.semesters] : data.semesters;
  if (options.length <= 1) return null;
  return (
    <form method="get" className="flex flex-wrap items-end gap-2 print:hidden" role="search" aria-label="Chọn học kỳ">
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Học kỳ</span>
        <select
          name="hk"
          defaultValue={data.semester?.id}
          className="h-10 rounded-lg border border-input bg-card px-3 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isCurrent ? " (hiện tại)" : ""}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="secondary">
        Xem
      </Button>
    </form>
  );
}
