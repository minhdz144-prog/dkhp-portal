"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, KeyRound, Mail, RotateCw } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useState, useSyncExternalStore, type BaseSyntheticEvent } from "react";
import { useForm, type FieldValues, type UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseRequestIds, REQUEST_PARAM, serializeRequestIds } from "@/lib/password-reset-url";
import { cn } from "@/lib/utils";
import {
  confirmPasswordResetAction,
  requestPasswordResetAction,
  type ResetConfirmState,
  type ResetRequestState,
} from "@/server/actions/password-reset";
import { resetConfirmSchema, resetRequestSchema, type ResetConfirmInput, type ResetRequestInput } from "@/validations/password-reset";

const RESEND_SECONDS = 60;
const noop = () => () => {};
const NO_CONFIRM: ResetConfirmState = {};
const PAGE = "/quen-mat-khau";
/** Mã yêu cầu ở URL (`?yc=`): tải lại trang / điện thoại giải phóng tab vẫn nhập tiếp được mã (red team #9). Không phải bí mật: thiếu mã 8 số thì vô dụng. */
const readUrl = () => new URLSearchParams(window.location.search).get(REQUEST_PARAM) ?? "";

/** Hợp lệ phía client → gửi CHÍNH form đó cho Server Action (không để React tự xóa ô sau khi gửi — mã 8 số còn dùng lại). */
function submitTo<T extends FieldValues>(form: UseFormReturn<T>, action: (data: FormData) => void) {
  return form.handleSubmit((_values: T, event?: BaseSyntheticEvent) => {
    const el = event?.target;
    if (!(el instanceof HTMLFormElement)) return;
    const data = new FormData(el);
    startTransition(() => action(data));
  });
}

function ErrorBox({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}

const linkClass = "rounded-sm text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Bước 1: mã đăng nhập. Phản hồi luôn như nhau dù tài khoản có hay không. */
function RequestForm({ state, action, pending }: { state: ResetRequestState; action: (d: FormData) => void; pending: boolean }) {
  const form = useForm<ResetRequestInput>({ resolver: zodResolver(resetRequestSchema), defaultValues: { username: "" } });
  const error = form.formState.errors.username?.message;
  return (
    <form action={action} onSubmit={submitTo(form, action)} noValidate className="space-y-4">
      <ErrorBox message={state.error} />
      <div className="space-y-2">
        <Label htmlFor="username">Mã sinh viên / Mã giảng viên</Label>
        <Input
          id="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "username-error" : undefined}
          {...form.register("username")}
        />
        {error && (
          <p id="username-error" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        <Mail className="size-4" aria-hidden="true" />
        {pending ? "Đang gửi…" : "Gửi mã"}
      </Button>
    </form>
  );
}

/** "Gửi lại mã" — chờ 60 s (chỉ khi có JavaScript; máy chủ vẫn giới hạn 3 mã/giờ). Đặt `key` = mã yêu cầu để đếm lại từ đầu. */
function ResendForm({ username, previous, action, pending }: { username: string; previous: string; action: (d: FormData) => void; pending: boolean }) {
  const [left, setLeft] = useState(0); // HTML máy chủ: 0 → tắt JavaScript vẫn bấm được
  useEffect(() => {
    const until = Date.now() + RESEND_SECONDS * 1000;
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 500);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return (
    <form action={action}>
      <input type="hidden" name="username" value={username} />
      <input type="hidden" name="previous" value={previous} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending || left > 0}>
        <RotateCw className="size-4" aria-hidden="true" />
        {left > 0 ? `Gửi lại mã (chờ ${left} giây)` : "Gửi lại mã"}
      </Button>
    </form>
  );
}

const PASSWORD_FIELDS = [
  { name: "newPassword", label: "Mật khẩu mới", hint: "Tối thiểu 8 ký tự, có cả chữ và số; không chứa ngày sinh hay mã đăng nhập của bạn." },
  { name: "confirmPassword", label: "Nhập lại mật khẩu mới", hint: undefined },
] as const;

/** Bước 2: mã 8 số trong thư + mật khẩu mới. */
function ConfirmForm({
  requestIds,
  state,
  action,
  pending,
}: {
  requestIds: string;
  state: ResetConfirmState;
  action: (d: FormData) => void;
  pending: boolean;
}) {
  const form = useForm<ResetConfirmInput>({
    resolver: zodResolver(resetConfirmSchema),
    defaultValues: { code: "", newPassword: "", confirmPassword: "" },
    // Báo lỗi khi GỬI (không phải khi rời ô): dòng lỗi chèn vào lúc nhấn chuột đẩy liên kết/nút bên dưới đi → mất cú bấm (E2E bắt được)
  });
  const { errors } = form.formState;
  const codeError = errors.code?.message ?? state.fieldErrors?.code;
  return (
    <form action={action} onSubmit={submitTo(form, action)} noValidate className="space-y-4">
      <ErrorBox message={state.error} />
      <input type="hidden" name="requestIds" value={requestIds} />
      <div className="space-y-2">
        <Label htmlFor="code">Mã 8 số trong thư</Label>
        <Input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="font-mono tracking-widest tabular-nums"
          aria-invalid={Boolean(codeError)}
          aria-describedby={codeError ? "code-error" : undefined}
          {...form.register("code")}
        />
        {codeError && (
          <p id="code-error" className="text-sm text-destructive">
            {codeError}
          </p>
        )}
      </div>
      {PASSWORD_FIELDS.map((f) => {
        const error = errors[f.name]?.message ?? state.fieldErrors?.[f.name];
        const describedBy = [f.hint ? `${f.name}-hint` : null, error ? `${f.name}-error` : null].filter(Boolean).join(" ") || undefined;
        return (
          <div key={f.name} className="space-y-2">
            <Label htmlFor={f.name}>{f.label}</Label>
            <Input id={f.name} type="password" autoComplete="new-password" aria-invalid={Boolean(error)} aria-describedby={describedBy} {...form.register(f.name)} />
            {f.hint && (
              <p id={`${f.name}-hint`} className="text-xs text-muted-foreground">
                {f.hint}
              </p>
            )}
            {error && (
              <p id={`${f.name}-error`} className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        );
      })}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        <KeyRound className="size-4" aria-hidden="true" />
        {pending ? "Đang đặt…" : "Đặt mật khẩu mới"}
      </Button>
    </form>
  );
}

function Flow() {
  const fromUrl = useSyncExternalStore(noop, readUrl, () => "");
  const [request, requestAction, requesting] = useActionState(requestPasswordResetAction, {});
  const [confirm, confirmAction, confirming] = useActionState(confirmPasswordResetAction, NO_CONFIRM);
  // Lượt "Gửi lại mã" mới nhất trước; `confirm.ids` chỉ cần khi tắt JavaScript (trang dựng lại từ lượt bước 2); rồi tới URL
  const ids = request.ids?.length ? request.ids : confirm.ids?.length ? confirm.ids : parseRequestIds(fromUrl);
  const current = ids[0] ?? "";
  const chain = serializeRequestIds(ids);
  const requested = serializeRequestIds(request.ids ?? []);

  useEffect(() => {
    if (confirm.done) window.history.replaceState(null, "", window.location.pathname);
    else if (requested) {
      window.history.replaceState(null, "", `${window.location.pathname}?${REQUEST_PARAM}=${requested}`);
      document.getElementById("code")?.focus(); // bước 1 → 2 (và gửi lại): ô mã là việc kế tiếp
    }
  }, [requested, confirm.done]);

  return (
    <div className="space-y-4">
      {/* Vùng thông báo LUÔN có mặt, chỉ đổi nội dung → trình đọc màn hình đọc được lúc chuyển bước */}
      <div role="status" className={cn("text-sm", !confirm.done && !current && "sr-only")}>
        {confirm.done ? (
          <p className="flex gap-2.5 rounded-lg border border-success/30 bg-success-subtle px-3.5 py-3">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Đã đặt mật khẩu mới.</strong> Mọi thiết bị đang đăng nhập tài khoản này đã bị đăng xuất.
            </span>
          </p>
        ) : current ? (
          <div className="space-y-2 rounded-lg border bg-surface-muted px-3.5 py-3">
            <p>
              Nếu mã đăng nhập đúng và tài khoản có email trường cấp, mã đã được gửi. Kiểm tra hộp thư (cả Thư rác) — mã hết hạn sau 10
              phút. Không nhận được: báo người đã cấp tài khoản Ntt.site.
            </p>
            {request.username && (
              <p>
                Mã đăng nhập bạn vừa nhập: <span className="font-mono font-semibold tabular-nums">{request.username}</span>
              </p>
            )}
          </div>
        ) : null}
      </div>

      {confirm.done ? (
        <Button size="lg" className="w-full" render={<Link href="/dang-nhap" />}>
          Đăng nhập
        </Button>
      ) : current ? (
        <>
          <ConfirmForm
            requestIds={chain}
            // Lỗi của mã yêu cầu cũ không treo lại sau khi "Gửi lại mã"
            state={confirm.ids === undefined || confirm.ids[0] === current ? confirm : NO_CONFIRM}
            action={confirmAction}
            pending={confirming}
          />
          <ErrorBox message={request.error} />
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
            {request.username && <ResendForm key={current} username={request.username} previous={chain} action={requestAction} pending={requesting} />}
            {/* Gõ nhầm mã đăng nhập: màn hình cố ý không nói đúng/sai → phải luôn quay lại bước 1 được. Thẻ a thường = tải mới, sạch trạng thái */}
            <a href={PAGE} className={linkClass}>
              Nhập mã đăng nhập khác
            </a>
          </div>
        </>
      ) : (
        <RequestForm state={request} action={requestAction} pending={requesting} />
      )}
    </div>
  );
}

/**
 * QUÊN MẬT KHẨU (T11.04): 2 bước trên 1 trang, chạy được khi tắt JavaScript (mã yêu cầu ở ô ẩn). Có JavaScript: mã yêu cầu còn ở
 * URL → tải lại vẫn tiếp tục được. Không lưu gì ở trình duyệt (danh mục cookie/khóa giữ nguyên).
 *
 * Rời trang → dựng lại form MỚI: Next giữ trang cũ trong `<Activity>` ẩn (ô đã gõ, kết quả lượt trước còn nguyên) → người sau trên
 * máy chung sẽ thấy mã / mật khẩu đã gõ, hoặc chỉ thấy "Đã đặt mật khẩu mới" mà không có form (review M3). `<Activity>` ẩn = chạy
 * cleanup, lúc đó URL đã là trang khác (StrictMode ở dev cũng chạy cleanup nhưng URL chưa đổi → không dựng lại giữa chừng).
 */
export function ForgotPasswordForm() {
  const [visit, setVisit] = useState(0);
  useEffect(
    () => () => {
      if (window.location.pathname !== PAGE) setVisit((v) => v + 1);
    },
    [],
  );
  return <Flow key={visit} />;
}
