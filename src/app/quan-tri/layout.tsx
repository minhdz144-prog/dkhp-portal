import { AppShell } from "@/components/features/shell/app-shell";

/**
 * Layout khu vực — shell tĩnh + RoleGate (trong Suspense) bọc nội dung.
 * ⚠ Layout KHÔNG chặn được page (render song song): mọi page.tsx phải gọi requirePageUser("admin") dòng đầu.
 */
export default function Layout({ children }: LayoutProps<"/quan-tri">) {
  return <AppShell role="admin">{children}</AppShell>;
}
