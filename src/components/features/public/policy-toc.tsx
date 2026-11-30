/** Một mục của trang chính sách: `id` là neo có thật trên trang, `title` là đúng chữ của tiêu đề h2. */
export type PolicySection = { id: string; title: string };

/**
 * Mục lục neo cho các trang chính sách (T11.01) — server component, liên kết `#id` thuần: không cần JavaScript.
 * Trang truyền CHÍNH danh sách mục mà nó render (E2E `install.spec` so chữ và thứ tự với h2 thật).
 */
export function PolicyToc({ sections }: { sections: readonly PolicySection[] }) {
  return (
    <nav aria-label="Mục lục" className="rounded-2xl border bg-surface p-4">
      <ol className="grid list-decimal gap-x-6 gap-y-1.5 pl-5 text-sm sm:grid-cols-2">
        {sections.map((s) => (
          <li key={s.id} className="text-muted-foreground">
            <a
              href={`#${s.id}`}
              className="rounded-sm text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {s.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
