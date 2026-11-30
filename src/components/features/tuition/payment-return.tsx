"use client";

import { CircleAlert, CircleCheck, Clock3, Search, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDateTimeVN } from "@/lib/datetime";
import { formatVnd } from "@/lib/tuition";
import { syncPaymentAction } from "@/server/actions/payment";
import type { PaymentSync } from "@/server/services/payment.service";

const RETRIES = 3;
const RETRY_MS = 3000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type View = { kind: "loading" } | { kind: "not-found" } | { kind: "error"; message: string } | { kind: "done"; data: PaymentSync };

/**
 * TRANG TRẢ VỀ của VNPay (Gđ 14, P3). Đọc NGUYÊN chuỗi truy vấn trên thanh địa chỉ → gửi máy chủ 1 lần: chữ ký đúng → ghi
 * nhận (ADR 1); thiếu/sai → máy chủ hỏi lại VNPay. Còn "đang chờ" → hỏi lại tối đa 3 lần, cách 3 s. KHÔNG chuyển hướng theo
 * tham số — chỉ có liên kết cố định về trang Học phí. Hết "đang chờ" → `router.refresh()` 1 lần để chuông/thanh trên (dữ liệu
 * máy chủ nạp TRƯỚC lúc xác nhận) hiện thông báo vừa ghi.
 */
export function PaymentReturn() {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const raw = window.location.search.slice(1);
    const txnRef = new URLSearchParams(raw).get("vnp_TxnRef") ?? "";
    void (async () => {
      let first: PaymentSync | null = null;
      for (let i = 0; i <= RETRIES; i++) {
        const res = await syncPaymentAction(txnRef, i === 0 ? raw || null : null);
        if (!res.ok) {
          setView(res.code === "NOT_FOUND" ? { kind: "not-found" } : { kind: "error", message: res.error });
          return;
        }
        first ??= res.data;
        const data = { ...res.data, returnVerified: first.returnVerified };
        setView({ kind: "done", data });
        if (res.data.status !== "pending") {
          router.refresh();
          return;
        }
        if (i < RETRIES) await sleep(RETRY_MS);
      }
    })();
  }, [router]);

  return (
    <div className="space-y-6" aria-live="polite">
      <Result view={view} />
      <Button variant="outline" render={<Link href="/sinh-vien/hoc-phi" />}>
        Về trang Học phí
      </Button>
    </div>
  );
}

function Result({ view }: { view: View }) {
  if (view.kind === "loading") return <Box icon={Search} title="Đang kiểm tra kết quả với VNPay…" />;
  if (view.kind === "not-found") return <Box icon={CircleAlert} tone="danger" title="Không tìm thấy giao dịch" body="Giao dịch không tồn tại hoặc không thuộc tài khoản của bạn." />;
  if (view.kind === "error") return <Box icon={CircleAlert} tone="danger" title="Chưa kiểm tra được giao dịch" body={view.message} />;
  const d = view.data;
  const invalid = d.returnVerified === false ? "Dữ liệu trả về không hợp lệ — đã hỏi lại VNPay. " : "";
  switch (d.status) {
    case "paid":
      return (
        <Box icon={CircleCheck} tone="success" title={`Đã thanh toán ${formatVnd(d.amount)}`}
          body={`${invalid}Mã giao dịch ${d.txnRef}${d.paidAt ? ` · lúc ${formatDateTimeVN(new Date(d.paidAt))}` : ""}.`} />
      ); // prettier-ignore
    case "failed":
      return <Box icon={XCircle} tone="danger" title="Thanh toán không thành công" body={`${invalid}${d.message || "Giao dịch không thành công."} Bạn có thể tạo lệnh mới ở trang Học phí.`} />;
    case "review":
      return <Box icon={CircleAlert} tone="warn" title="Giao dịch đang đối soát" body={`${invalid}VNPay báo giao dịch cần đối soát — Phòng Đào tạo sẽ xử lý. Không thanh toán lại.`} />;
    case "expired":
      return <Box icon={Clock3} tone="warn" title="Lệnh thanh toán đã hết hạn" body={`${invalid}VNPay chưa ghi nhận giao dịch này. Nếu tài khoản đã bị trừ tiền, hệ thống vẫn ghi nhận khi VNPay báo về.`} />;
    default:
      return <Box icon={Clock3} title="Đang chờ xác nhận" body={`${invalid}VNPay chưa xác nhận giao dịch ${d.txnRef}. Bấm "Kiểm tra lại với VNPay" ở trang Học phí sau ít phút.`} />;
  }
}

function Box({ icon: Icon, title, body, tone }: { icon: typeof Search; title: string; body?: string; tone?: "success" | "danger" | "warn" }) {
  const color = tone === "success" ? "text-success" : tone === "danger" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-primary";
  return (
    <div className="flex items-start gap-3 rounded-2xl border bg-surface p-5" data-testid="ket-qua-thanh-toan">
      <Icon className={`mt-0.5 size-6 shrink-0 ${color}`} aria-hidden="true" />
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        {body && <p className="text-sm text-muted-foreground">{body}</p>}
      </div>
    </div>
  );
}
