"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { grantAssistantConsentAction } from "@/server/actions/assistant";
import { assistantStore } from "./assistant-store";
import { focusComposer } from "./focus";

/**
 * "Trước khi bắt đầu" — THAY ô nhập khi chưa đồng ý (không modal, không cướp focus). Nói thật: dữ liệu đi Google (gói
 * miễn phí), người của Google có thể đọc, Ntt.site lưu 180 ngày. Ô "Tôi từ 18 tuổi trở lên" bắt buộc (điều khoản
 * Gemini API) — nút chính mờ tới khi tick. Im lặng ≠ đồng ý: "Để sau" không lưu gì.
 */
export function ConsentGate({ version, onLater, compact }: { version: string; onLater: () => void; compact?: boolean }) {
  const [age, setAge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const headingId = useId();
  const ageId = useId();

  const agree = () =>
    startTransition(async () => {
      setError(null);
      const res = await grantAssistantConsentAction({ version, ageConfirmed: true });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      assistantStore.grantConsentLocally();
      focusComposer();
    });

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-2xl border bg-surface p-4 text-sm">
      <h2 id={headingId} className="flex items-center gap-2 text-base font-semibold">
        <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
        Trước khi bắt đầu
      </h2>
      <ul className={compact ? "list-disc space-y-1 pl-5 text-xs" : "list-disc space-y-1.5 pl-5"}>
        <li>
          Câu hỏi của bạn và phần dữ liệu học tập Trợ lý tra (thời khóa biểu, điểm, chương trình đào tạo, đăng ký) được gửi tới
          <strong> Google Gemini API, gói miễn phí</strong>, xử lý ngoài Việt Nam. Không gửi họ tên, mã sinh viên, email của bạn
          hay tên giảng viên; dãy số dài bị che trước khi gửi.
        </li>
        <li>
          Theo điều khoản của gói miễn phí, Google dùng nội dung để cải thiện sản phẩm và <strong>người của Google có thể đọc</strong>.
          Đừng nhập số giấy tờ, số điện thoại hay mật khẩu.
        </li>
        <li>Ntt.site lưu cuộc trò chuyện <strong>180 ngày</strong> kể từ lần hỏi cuối; bạn xóa được bất cứ lúc nào.</li>
        <li>Trợ lý chỉ xem dữ liệu, không đăng ký hay hủy thay bạn, và có thể trả lời sai — hãy đối chiếu thẻ dữ liệu.</li>
      </ul>
      <p className="text-xs text-muted-foreground">
        Chi tiết ở{" "}
        <Link href="/quyen-rieng-tu#tro-ly-ai" className="text-primary underline underline-offset-2">
          Quyền riêng tư — Trợ lý AI
        </Link>
        .
      </p>
      <div className="flex items-center gap-2">
        <input
          id={ageId}
          type="checkbox"
          checked={age}
          onChange={(e) => setAge(e.target.checked)}
          className="size-5 shrink-0 accent-[var(--primary)]"
        />
        <label htmlFor={ageId} className="font-medium">
          Tôi từ 18 tuổi trở lên
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={agree} disabled={!age || pending}>
          {pending ? "Đang lưu…" : "Đồng ý và bắt đầu"}
        </Button>
        <Button variant="ghost" onClick={onLater}>
          Để sau
        </Button>
      </div>
    </section>
  );
}
