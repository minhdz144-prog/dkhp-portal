import { expect, test } from "@playwright/test";
import { shot } from "./helpers";

test.describe("Cổng công khai", () => {
  // T7.07: web như sản phẩm thật — thương hiệu Ntt.site, không còn dải "demo"; vẫn giữ 1 câu "không phải trang chính thức"
  test("thương hiệu Ntt.site + câu tuyên bố ở chân trang, không còn dải demo", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/^Ntt\.site/);
    await expect(page.getByRole("link", { name: "Ntt.site — về trang chủ" }).first()).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
    // 24/11 (Minh chọn, kiểu EduTalk): "sản phẩm khóa luận tốt nghiệp" thay câu "cổng độc lập"
    await expect(page.locator("footer")).toContainText(
      "Ntt.site là sản phẩm khóa luận tốt nghiệp, không phải cổng thông tin chính thức của Trường Đại học Nguyễn Tất Thành.",
    );

    // Trang 404 cũng không còn dải demo (trước đây có DemoBanner riêng)
    const res = await page.goto("/khong-ton-tai-t707");
    expect(res?.status()).toBe(404);
    await expect(page.getByText("Không tìm thấy trang")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ntt.site — về trang chủ" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/demo|Lộ Trình/i);
  });

  test("trang chủ → thông báo → chi tiết có nguồn + bài gốc", async ({ page }) => {
    await page.goto("/");
    // 24/11: slide đầu trang (H1 đổi theo slide — HTML máy chủ luôn là slide 1)
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Đăng ký học phần tại NTTU|Tra cứu|Xếp thời khóa biểu|Trợ lý AI|Thông báo/);
    await shot(page, "01-trang-chu");

    await page.getByRole("link", { name: "Xem thông báo" }).click();
    await expect(page).toHaveURL(/\/thong-bao$/);
    await page.getByRole("link", { name: "Học phí", exact: true }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Học phí");
    await shot(page, "02-thong-bao-hoc-phi");

    await page.locator('a[href^="/thong-bao/bai/"]').first().click();
    await expect(page.getByText("Nguồn:").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Xem bài gốc/ })).toHaveAttribute("target", "_blank");
    await shot(page, "03-chi-tiet-tin");
  });

  test("CTĐT dạng cây: bấm mã tiên quyết nhảy tới học phần", async ({ page }) => {
    await page.goto("/chuong-trinh-dao-tao");
    await page.getByRole("link", { name: /Kỹ thuật phần mềm/ }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Kỹ thuật phần mềm");
    // Bản đồ tuyến công khai: tô chuỗi tiên quyết dài nhất (T5.03)
    await expect(page.getByText(/Chuỗi tiên quyết dài nhất/)).toBeVisible();
    await expect(page.getByRole("group", { name: /Bản đồ tuyến chương trình đào tạo/ })).toBeVisible();
    await page.getByRole("link", { name: "MA1001" }).first().click();
    await expect(page).toHaveURL(/#hp-MA1001$/);
    await shot(page, "04-ctdt-cay");
  });

  // Lỗi có sẵn tìm ra khi quay video hướng dẫn (T8.01): Edge tự thêm nút "hiện mật khẩu" (::-ms-reveal) chồng lên nút riêng
  test("đăng nhập: chỉ 1 nút hiện mật khẩu — ẩn nút có sẵn của Edge", async ({ page }) => {
    await page.goto("/dang-nhap");
    const password = page.getByLabel("Mật khẩu", { exact: true });
    // getComputedStyle(el, "::-ms-reveal") luôn rỗng (đã thử) → tìm trong CSSOM quy tắc ::-ms-reveal{display:none} khớp ô này
    const hidden = await password.evaluate((el) => {
      const walk = (rules: CSSRuleList): boolean =>
        [...rules].some((r) =>
          r instanceof CSSStyleRule
            ? r.selectorText.includes("::-ms-reveal") && r.style.display === "none" && el.matches(r.selectorText.replaceAll("::-ms-reveal", ""))
            : "cssRules" in r && walk((r as CSSGroupingRule).cssRules),
        );
      return [...document.styleSheets].some((s) => {
        try {
          return walk(s.cssRules);
        } catch {
          return false;
        }
      });
    });
    expect(hidden, "thiếu quy tắc ẩn nút hiện mật khẩu của Edge").toBe(true);
    await expect(page.getByRole("button", { name: "Hiện mật khẩu" })).toBeVisible();
  });

  test("tìm thông báo không có kết quả + trang 404 tiếng Việt", async ({ page }) => {
    await page.goto("/thong-bao?q=khongcotinnao");
    await expect(page.getByText("Không có thông báo nào khớp")).toBeVisible();
    await page.goto("/trang-khong-ton-tai");
    await expect(page.getByText("Không tìm thấy trang")).toBeVisible();
  });
});
