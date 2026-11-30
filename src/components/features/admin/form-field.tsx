import { Label } from "@/components/ui/label";

/** Ô form có nhãn + mô tả + lỗi (dùng chung mọi form quản trị). */
export function FormField({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    // min-w-0 (cả ô lẫn con trực tiếp): phần tử lưới mặc định min-width:auto → ô ngày giờ gốc/nút chọn rộng hơn cột sẽ
    // tràn sang cột bên (T8.01: "Hạn hủy" tràn khỏi hộp thoại, ô "Tên đợt" đè nút chọn "Học kỳ" ở 1280px)
    <div className="grid min-w-0 gap-1.5 *:min-w-0">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Thông báo lỗi chung của form (lỗi từ server). */
export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-sm text-destructive">
      {message}
    </p>
  );
}

/** Lớp CSS cho <textarea>/<input type=date…> tự viết, đồng bộ với `Input`. */
export const nativeInputClass =
  "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive";
