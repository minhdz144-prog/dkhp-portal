"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "@/lib/utils";

/**
 * Công tắc bật/tắt (T9.03) — bọc Base UI `Switch` (đã có trong `@base-ui/react`, không thư viện mới).
 * Base UI render `<span role="switch" aria-checked>` + `<input type="checkbox">` ẩn; trạng thái qua `data-checked` /
 * `data-unchecked` / `data-disabled`. Bọc trong `<label>` để cả dòng chữ bấm được (vùng chạm ≥ 44px).
 */
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-input p-0.5 transition-colors outline-none",
        "focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-primary dark:bg-input/80 dark:data-checked:bg-primary",
        "data-disabled:cursor-not-allowed data-disabled:opacity-70",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-5 rounded-full bg-background shadow-sm ring-0 transition-transform motion-reduce:transition-none data-checked:translate-x-5"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
