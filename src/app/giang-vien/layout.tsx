import { AppShell } from "@/components/features/shell/app-shell";

/**
 * Layout khu vực — shell tĩnh + RoleGate (trong Suspense) bọc nội dung.
 * ⚠ Layout KHÔNG chặn được page (render song song): mọi page.tsx phải gọi requirePageUser("lecturer") dòng đầu.
 */
export default function Layout({ children }: LayoutProps<"/giang-vien">) {
  return <AppShell role="lecturer">{children}</AppShell>;
}
