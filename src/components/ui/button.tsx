import * as React from "react"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "fx-shine bg-primary text-primary-foreground shadow-[0_8px_20px_-8px_color-mix(in_srgb,var(--primary)_75%,transparent)] hover:bg-primary/90 hover:shadow-[0_10px_24px_-8px_color-mix(in_srgb,var(--primary)_85%,transparent)] active:translate-y-px",
        coral: "bg-coral text-coral-foreground shadow-sm hover:bg-coral/85",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        // Ntt.site: cao 40px (mặc định) để dễ chạm trên điện thoại — shadcn gốc chỉ 32px
        default:
          "h-10 gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-[min(var(--radius-md),12px)] px-3 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 gap-2 rounded-xl px-5 text-base has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4 [&_svg:not([class*='size-'])]:size-5",
        icon: "size-10",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  nativeButton,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  // Ntt.site: Button dùng để HIỂN THỊ LIÊN KẾT (render={<Link />} / <a>) → chỉ áp kiểu dáng nút lên chính
  // phần tử liên kết, KHÔNG bọc qua Base UI Button. Lý do a11y: Base UI sẽ gắn role="button" cho <a>
  // (trình đọc màn hình đọc liên kết điều hướng thành "nút") và cảnh báo "nativeButton" (phát hiện bằng E2E).
  // v3 (T7.01): mọi nhánh gắn `data-variant` → E2E đo "1 nút chính/màn" bằng
  // `main [data-slot="button"][data-variant="default"]` (Badge/TabsList cũng có data-variant nên phải kèm data-slot).
  const { render, children, ...rest } = props
  if (React.isValidElement(render) && render.type !== "button") {
    const link = render as React.ReactElement<Record<string, unknown> & { className?: string }>
    return React.cloneElement(
      link,
      { ...(rest as Record<string, unknown>), "data-slot": "button", "data-variant": variant, className: cn(buttonVariants({ variant, size, className }), link.props.className) },
      children as React.ReactNode,
    )
  }
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      nativeButton={nativeButton}
      render={render}
      className={cn(buttonVariants({ variant, size, className }))}
      {...rest}
    >
      {children}
    </ButtonPrimitive>
  )
}

export { Button, buttonVariants }
