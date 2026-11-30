import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Ô tìm kiếm cho bảng dữ liệu — form GET thuần (Server Component, chạy cả khi chưa tải JS).
 * Gửi form → URL đổi thành ?q=… (trang về 1) → page đọc searchParams và truy vấn phía server.
 */
export function SearchForm({
  defaultValue,
  placeholder = "Tìm kiếm…",
  label = "Tìm kiếm",
}: {
  defaultValue: string;
  placeholder?: string;
  label?: string;
}) {
  return (
    <form role="search" method="get" className="flex w-full max-w-md gap-2">
      <label htmlFor="table-search" className="sr-only">
        {label}
      </label>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input id="table-search" name="q" type="search" defaultValue={defaultValue} placeholder={placeholder} className="pl-9" />
      </div>
      <Button type="submit" variant="secondary">
        Tìm
      </Button>
    </form>
  );
}
