import { MapPinOff } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { EmptyState } from "@/components/features/common/empty-state";
import { Button } from "@/components/ui/button";

/** Trang 404 toàn site (URL không tồn tại hoặc gọi `notFound()`). */
export default function NotFound() {
  return (
    <>
      <main tabIndex={-1} className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-8 px-4 py-16 outline-none">
        <Logo />
        <EmptyState
          icon={MapPinOff}
          className="w-full"
          title="Không tìm thấy trang"
          description="Đường dẫn không tồn tại hoặc trang đã được chuyển đi. Hãy kiểm tra lại địa chỉ hoặc quay về trang chủ."
          action={<Button render={<Link href="/" />}>Về trang chủ</Button>}
        />
      </main>
    </>
  );
}
