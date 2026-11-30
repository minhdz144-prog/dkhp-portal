import { Download } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Dữ liệu của tôi (T11.02, chỉ trang Tài khoản của SV) — form thường gửi tới route handler, không cần React chạy. */
export function MyDataSection() {
  return (
    <section aria-labelledby="du-lieu" className="rounded-2xl border bg-surface p-5 lg:col-span-2">
      <h2 id="du-lieu" className="mb-1 text-sm font-semibold">
        Dữ liệu của tôi
      </h2>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Tải một tệp JSON gồm: hồ sơ, thời khóa biểu học kỳ hiện tại, các lượt đăng ký và danh sách chờ, bảng điểm, 100 thông báo
        gần nhất, 20 cuộc trò chuyện gần nhất với Trợ lý AI. Tối đa 3 lần mỗi ngày. Tệp có dữ liệu cá nhân của bạn — đừng tải
        trên máy dùng chung. Xem thêm{" "}
        <Link
          href="/quyen-rieng-tu#may-chu"
          className="rounded-sm text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          máy chủ lưu gì
        </Link>
        .
      </p>
      <form method="post" action="/sinh-vien/tai-khoan/du-lieu" className="mt-4">
        <Button type="submit" variant="secondary">
          <Download className="size-4" aria-hidden="true" /> Tải dữ liệu của tôi
        </Button>
      </form>
    </section>
  );
}
