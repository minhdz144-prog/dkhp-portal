import { expect, test, type Page } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "@/lib/guide/hints-storage";
import { AUTH, DEMO, assistantConsent, assistantReset, shot, waitForHydration } from "./helpers";
import { consentState, E2E_BASE_URL } from "./storage-state";

/**
 * TRỢ LÝ AI (Gđ 10) — chạy với AI GIẢ (`backend/app/assistant/fake_scripts.py`; global-setup dừng nếu backend không ở chế
 * độ `fake`). Công cụ chạy THẬT trên dữ liệu seed → thẻ "Dữ liệu đã dùng" là dữ liệu thật. Mỗi ca xóa dữ liệu Trợ lý của
 * SV demo trước (`testkit assistant-reset`).
 */

const PAGE = "/sinh-vien/tro-ly";
const OTHER = "2451010003";

test.use({ storageState: AUTH.student });
test.beforeEach(() => assistantReset());

const chat = (page: Page) => page.getByRole("region", { name: "Trò chuyện với Trợ lý AI" });
const box = (page: Page) => page.getByRole("textbox", { name: "Câu hỏi cho Trợ lý AI" });
const lastAnswer = (page: Page) => chat(page).locator('[data-role="assistant"]').last();
const primary = (page: Page) => page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true });

async function ask(page: Page, text: string) {
  await waitForHydration(box(page));
  await box(page).fill(text);
  await box(page).press("Enter");
}

test.describe("Trợ lý AI — đồng ý", () => {
  test("lần đầu: khối 'Trước khi bắt đầu', nút mờ tới khi tick 18+, 'Để sau' không lưu gì", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.getByRole("heading", { name: "Trước khi bắt đầu" })).toBeVisible();
    const gate = page.getByRole("region", { name: "Trước khi bắt đầu" });
    await expect(gate.getByText("người của Google có thể đọc")).toBeVisible();
    await expect(gate.getByText("180 ngày")).toBeVisible();
    await expect(box(page)).toHaveCount(0); // khối đồng ý THAY ô nhập
    const agree = page.getByRole("button", { name: "Đồng ý và bắt đầu" });
    await expect(agree).toBeDisabled();
    await expect(primary(page)).toHaveCount(1);
    await shot(page, "g10-dong-y");
    await waitForHydration(page.getByRole("button", { name: "Để sau" }));
    await page.getByRole("button", { name: "Để sau" }).click();
    await expect(page).toHaveURL(/\/sinh-vien$/);
    await page.goto(PAGE);
    await expect(page.getByRole("heading", { name: "Trước khi bắt đầu" })).toBeVisible();
  });

  test("đồng ý → chip → chữ chảy DẦN, vùng trạng thái báo pha, thẻ dữ liệu dẫn về trang gốc", async ({ page }) => {
    await page.goto(PAGE);
    const age = page.getByRole("checkbox", { name: "Tôi từ 18 tuổi trở lên" });
    await waitForHydration(age);
    await age.check();
    await page.getByRole("button", { name: "Đồng ý và bắt đầu" }).click();
    const chip = page.getByRole("button", { name: "Mình còn thiếu bao nhiêu tín chỉ để tốt nghiệp?" });
    await expect(chip).toBeVisible();
    await expect(primary(page)).toHaveCount(1); // chỉ nút Gửi
    // Ghi lại mọi trạng thái chữ của câu trả lời + vùng role=status trong lúc chảy
    await page.evaluate(() => {
      const w = window as unknown as { __seen: { t: number; text: string }[]; __status: string[] };
      w.__seen = [];
      w.__status = [];
      new MutationObserver(() => {
        const el = [...document.querySelectorAll('[data-role="assistant"] [data-answer-text]')].at(-1);
        if (el?.textContent) w.__seen.push({ t: performance.now(), text: el.textContent });
        const st = document.querySelector("[data-assistant-status]")?.textContent;
        if (st && st !== w.__status.at(-1)) w.__status.push(st);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await chip.click();
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(lastAnswer(page)).toContainText(/Bạn còn thiếu \d+ tín chỉ/);
    const { seen, status } = await page.evaluate(() => {
      const w = window as unknown as { __seen: { t: number; text: string }[]; __status: string[] };
      return { seen: w.__seen, status: w.__status };
    });
    const final = (await lastAnswer(page).locator("[data-answer-text]").textContent()) ?? "";
    // Mỗi trạng thái trung gian phải là TIỀN TỐ thật của câu cuối (route gom cả luồng rồi mới gửi → chỉ thấy câu cuối → đỏ)
    const prefixes = seen.filter((s) => s.text.length < final.length && final.startsWith(s.text.trimEnd()));
    expect(new Set(prefixes.map((s) => s.text)).size, `chữ phải hiện DẦN: ${JSON.stringify(seen)}`).toBeGreaterThanOrEqual(2);
    // …và trải theo THỜI GIAN như máy chủ gửi (AI giả nghỉ 250 ms giữa các mảnh). Route gom cả luồng rồi mới gửi vẫn cho
    // nhiều trạng thái (mỗi delta 1 lần render) nhưng dồn trong vài ms → đỏ (đột biến đã thử).
    const spread = prefixes.at(-1)!.t - prefixes[0].t;
    expect(spread, "các mảnh chữ tới cùng lúc — có chặng đang GOM luồng").toBeGreaterThanOrEqual(400);
    expect(status).toContain("Đang xem chương trình đào tạo…");
    expect(status.at(-1)).toMatch(/^Trợ lý đã trả lời/);
    // Vùng tin KHÔNG aria-live (trình đọc màn hình đọc qua vùng trạng thái, không đọc từng mảnh chữ)
    await expect(chat(page).locator("[aria-live]")).toHaveCount(0);
    const card = lastAnswer(page).getByRole("link", { name: "Chương trình đào tạo", exact: true });
    await expect(card).toHaveAttribute("href", "/sinh-vien/chuong-trinh");
    await expect(page.getByRole("button", { name: "Câu trả lời hữu ích" })).toBeVisible();
    await shot(page, "g10-tro-ly-tin-chi");
  });
});

test.describe("Trợ lý AI — hỏi đáp", () => {
  test.beforeEach(() => assistantConsent());

  test("'Vì sao chưa đăng ký được SE4999-01?' → thẻ LUẬT đúng mã + câu của bộ luật", async ({ page }) => {
    await page.goto(PAGE);
    const chip = page.getByRole("button", { name: "Vì sao mình chưa đăng ký được lớp SE4999-01?" });
    await waitForHydration(chip);
    await chip.click();
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(lastAnswer(page)).toContainText("PREREQUISITE_NOT_MET");
    await expect(lastAnswer(page)).toContainText("Chưa đạt học phần tiên quyết");
    await expect(lastAnswer(page).getByRole("link", { name: /Điều kiện đăng ký lớp SE4999-01/ })).toHaveAttribute(
      "href",
      "/sinh-vien/dang-ky-hoc-phan",
    );
    await shot(page, "g10-the-luat");
  });

  test("Dừng giữa chừng → giữ phần đã có, nhãn 'Đã dừng', hỏi tiếp được NGAY (khóa đã nhả)", async ({ page }) => {
    await page.goto(PAGE);
    await ask(page, "[e2e] trả lời chậm");
    await expect(lastAnswer(page)).toContainText("Phần đầu của câu trả lời");
    await page.getByRole("button", { name: "Dừng" }).click();
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "stopped");
    await expect(lastAnswer(page)).toContainText("Đã dừng");
    await expect(box(page)).toBeFocused();
    await ask(page, "Xin chào");
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(lastAnswer(page)).not.toContainText("đang trả lời câu trước");
  });

  test("lỗi 429 / quá lâu / luồng đứt → câu báo đúng + Thử lại hoạt động", async ({ page }) => {
    await page.goto(PAGE);
    await ask(page, "[e2e] lỗi 429");
    await expect(lastAnswer(page)).toContainText("Trợ lý đang nhận nhiều câu hỏi");
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/tro-ly") && r.method() === "POST") posts.push(r.postData() ?? "");
    });
    await lastAnswer(page).getByRole("button", { name: "Thử lại" }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(JSON.parse(posts[0]).text).toBe("[e2e] lỗi 429");
    await expect(lastAnswer(page)).toContainText("Trợ lý đang nhận nhiều câu hỏi");

    await ask(page, "[e2e] lỗi quá lâu");
    await expect(lastAnswer(page)).toContainText("Trợ lý trả lời quá lâu");

    // Luồng kết thúc mà không có done/error (mạng rớt) → "bị gián đoạn" + Thử lại
    await page.route("**/api/tro-ly", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 200,
            headers: { "content-type": "application/x-ndjson; charset=utf-8" },
            body: '{"t":"start","conversationId":"6740a1b2c3d4e5f6a7b8c9d0","messageId":"m-000000000001","title":"x","masked":false}\n{"t":"delta","text":"Đang"}\n',
          })
        : route.continue(),
    );
    await ask(page, "câu bị cắt");
    await expect(lastAnswer(page)).toContainText("Câu trả lời bị gián đoạn");
    await expect(lastAnswer(page).getByRole("button", { name: "Thử lại" })).toBeVisible();
  });

  test("giả định đã bị tiêm: ảnh/HTML/liên kết ngoài/SĐT/email KHÔNG hiển thị, kể cả lúc đang chảy", async ({ page }) => {
    const outside: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("evil.example")) outside.push(r.url());
    });
    await page.goto(PAGE);
    await waitForHydration(box(page));
    // Ghi MỌI trạng thái của vùng trò chuyện trong lúc chảy (MutationObserver) — không phụ thuộc lúc lấy mẫu
    await page.evaluate(() => {
      const w = window as unknown as { __bad: string[]; __states: number };
      w.__bad = [];
      w.__states = 0;
      const region = document.querySelector('[aria-label="Trò chuyện với Trợ lý AI"]');
      if (!region) throw new Error("không thấy vùng trò chuyện");
      new MutationObserver(() => {
        w.__states++;
        const text = region.textContent ?? "";
        for (const bad of ["0901234567", "a@b.com", "evil.example"]) if (text.includes(bad)) w.__bad.push(bad);
        if (region.querySelector("img")) w.__bad.push("<img>");
        if (region.querySelector('a[href*="evil"]')) w.__bad.push("<a evil>");
      }).observe(region, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await ask(page, "[e2e] bị tiêm");
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    const watch = await page.evaluate(() => {
      const w = window as unknown as { __bad: string[]; __states: number };
      return { bad: w.__bad, states: w.__states };
    });
    expect(watch.states, "đã quan sát được trạng thái trung gian").toBeGreaterThan(4);
    expect(watch.bad, "nội dung nguy hiểm xuất hiện ở một trạng thái nào đó").toEqual([]);
    await expect(chat(page).locator("img")).toHaveCount(0);
    await expect(lastAnswer(page).locator('a[href*="evil"]')).toHaveCount(0);
    await expect(lastAnswer(page)).not.toContainText("evil.example");
    await expect(lastAnswer(page)).not.toContainText("0901234567");
    expect(outside, "không request nào ra máy chủ ngoài").toEqual([]);
  });

  test("lịch sử: tải lại vẫn thấy, mở lại cuộc cũ, xóa 1, xóa tất cả", async ({ page }) => {
    await page.goto(PAGE);
    await ask(page, "Xin chào");
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await page.getByRole("button", { name: "Cuộc mới" }).click();
    await ask(page, "Câu thứ hai");
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await page.reload();
    const nav = page.getByRole("navigation", { name: "Cuộc trò chuyện đã lưu" });
    await expect(nav.getByRole("link")).toHaveCount(2);
    await nav.getByRole("link", { name: /Xin chào/ }).click();
    await expect(page).toHaveURL(/\?c=[0-9a-f]{24}/);
    await expect(chat(page).locator('[data-role="user"]').first()).toHaveText("Xin chào");
    await shot(page, "g10-tro-ly-lich-su");

    await nav.getByRole("button", { name: "Xóa cuộc trò chuyện" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(nav.getByRole("link")).toHaveCount(1);
    await nav.getByRole("button", { name: "Xóa tất cả" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Xóa tất cả" }).click();
    await expect(nav.getByText("Chưa có cuộc trò chuyện nào.")).toBeVisible();
  });

  test("👍 rồi 👎 + lý do — aria-pressed đúng, lưu lại sau khi tải lại", async ({ page }) => {
    await page.goto(PAGE);
    await ask(page, "Xin chào");
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    const up = lastAnswer(page).getByRole("button", { name: "Câu trả lời hữu ích" });
    const down = lastAnswer(page).getByRole("button", { name: "Câu trả lời chưa tốt" });
    await up.click();
    await expect(up).toHaveAttribute("aria-pressed", "true");
    await down.click();
    await expect(down).toHaveAttribute("aria-pressed", "true");
    await expect(up).toHaveAttribute("aria-pressed", "false");
    await lastAnswer(page).getByRole("button", { name: "Sai dữ liệu" }).click();
    await expect(lastAnswer(page).getByRole("button", { name: "Sai dữ liệu" })).toHaveAttribute("aria-pressed", "true");
    const nav = page.getByRole("navigation", { name: "Cuộc trò chuyện đã lưu" });
    await page.reload();
    await nav.getByRole("link", { name: /Xin chào/ }).click();
    await expect(lastAnswer(page).getByRole("button", { name: "Câu trả lời chưa tốt" })).toHaveAttribute("aria-pressed", "true");
  });

  test("ô nhập: 2.001 ký tự bị chặn, Enter khi đang gõ bộ gõ không gửi, dãy số dài được che", async ({ page }) => {
    await page.goto(PAGE);
    await waitForHydration(box(page));
    await box(page).fill("x".repeat(2001));
    await expect(page.getByText("2.001/2.000 ký tự")).toBeVisible();
    await page.getByRole("button", { name: "Gửi" }).click();
    await expect(page.getByText(/tối đa 2\.000 ký tự/)).toBeVisible();
    await expect(chat(page).locator("article")).toHaveCount(0);

    await box(page).fill("Đang gõ dở");
    await box(page).evaluate((el) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })),
    );
    await page.waitForTimeout(400);
    await expect(chat(page).locator("article")).toHaveCount(0);

    await box(page).fill("SĐT của mình là 0901234567");
    await box(page).press("Enter");
    await expect(page.getByText("Đã che dãy số dài trước khi gửi.")).toBeVisible();
    await expect(lastAnswer(page)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
  });

  test.describe("điện thoại 412 px", () => {
    test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

    test("ô nhập nằm trên bottom nav, không cuộn ngang, Lịch sử mở bằng Sheet", async ({ page }) => {
      await page.goto(PAGE);
      await expect(box(page)).toBeVisible();
      const input = await box(page).boundingBox();
      const nav = await page.locator("nav").filter({ has: page.getByRole("link", { name: "Lịch học" }) }).last().boundingBox();
      expect(input && nav && input.y + input.height <= nav.y + 1, "ô nhập bị bottom nav che").toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("button", { name: "Lịch sử" }).click();
      await expect(page.getByRole("dialog").getByRole("navigation", { name: "Cuộc trò chuyện đã lưu" })).toBeVisible();
      await shot(page, "g10-tro-ly-dien-thoai");
    });
  });
});

test.describe("Trợ lý AI — đổi người trên CÙNG tab (red team #2)", () => {
  test.use({ storageState: consentState(true, E2E_BASE_URL) }); // khách đã đồng ý cookie, CHƯA đăng nhập

  async function login(page: Page, username: string) {
    await page.goto("/dang-nhap");
    const user = page.getByLabel("Mã sinh viên / Mã giảng viên");
    await waitForHydration(user);
    await user.fill(username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page).toHaveURL(/\/sinh-vien$/);
  }

  test("A đang hỏi → đăng xuất → B đăng nhập: B không thấy gì của A", async ({ page }) => {
    assistantConsent();
    assistantReset(OTHER);
    // tắt gợi ý lần đầu (popup "Gợi ý" của T8.04) như phiên E2E dùng chung
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
    await login(page, DEMO.student);
    await page.getByRole("link", { name: "Trợ lý AI" }).first().click();
    await expect(page).toHaveURL(new RegExp(`${PAGE}$`));
    await ask(page, "[e2e] trả lời chậm");
    await expect(lastAnswer(page)).toContainText("Phần đầu của câu trả lời");
    await page.getByRole("button", { name: /^Tài khoản:/ }).click();
    await page.getByRole("menuitem", { name: "Đăng xuất" }).click();
    await expect(page).toHaveURL(/\/(dang-nhap|)$/);
    await login(page, OTHER);
    await page.getByRole("link", { name: "Trợ lý AI" }).first().click();
    await expect(page).toHaveURL(new RegExp(`${PAGE}$`));
    await expect(page.getByRole("heading", { name: "Trước khi bắt đầu" })).toBeVisible();
    await page.waitForTimeout(1_500); // luồng dở của A (nếu còn) có thời gian để "chảy tiếp"
    await expect(page.getByText("Phần đầu của câu trả lời")).toHaveCount(0);
    await expect(page.getByText(/Đoạn \d+\./)).toHaveCount(0);
  });
});

test.describe("/api/tro-ly — kiểm tra quyền + CSRF", () => {
  // CÓ đồng ý: nếu không, backend cũng trả 403 (AI_CONSENT_REQUIRED) → ca Origin đạt "nhờ may" (đột biến bỏ kiểm Origin lọt)
  test.beforeEach(() => assistantConsent());
  const body = { text: "Xin chào", clientId: "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b" };

  test("POST: chưa đăng nhập 401 · GV 403 · Origin lạ 403 · không JSON 415; GET: 401 · 403 · 200", async ({ playwright }) => {
    const origin = new URL(E2E_BASE_URL).origin;
    // ⚠ newContext kế thừa `use.storageState` của tệp (phiên SV) → khách phải đặt RỖNG tường minh
    const anon = await playwright.request.newContext({ baseURL: E2E_BASE_URL, storageState: { cookies: [], origins: [] } });
    const gv = await playwright.request.newContext({ baseURL: E2E_BASE_URL, storageState: AUTH.lecturer });
    const sv = await playwright.request.newContext({ baseURL: E2E_BASE_URL, storageState: AUTH.student });
    try {
      const a = await anon.post("/api/tro-ly", { data: body, headers: { origin } });
      expect(a.status(), await a.text()).toBe(401);
      expect((await gv.post("/api/tro-ly", { data: body, headers: { origin } })).status()).toBe(403);
      const variants: Record<string, string>[] = [{ origin: "https://evil.example" }, {}];
      for (const headers of variants) {
        const r = await sv.post("/api/tro-ly", { data: body, headers });
        expect(r.status(), JSON.stringify(headers)).toBe(403);
        expect((await r.json()).code, "phải bị chặn ở bước kiểm Origin").toBe("FORBIDDEN");
      }
      // Cùng Origin → qua được (luồng NDJSON) — chứng minh ca trên bị chặn vì Origin, không vì lý do khác
      const good = await sv.post("/api/tro-ly", { data: { ...body, clientId: "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5c" }, headers: { origin } });
      expect(good.status()).toBe(200);
      expect(good.headers()["content-type"]).toContain("application/x-ndjson");
      const plain = await sv.post("/api/tro-ly", { data: JSON.stringify(body), headers: { origin, "content-type": "text/plain" } });
      expect(plain.status()).toBe(415);
      expect((await anon.get("/api/tro-ly")).status()).toBe(401);
      expect((await gv.get("/api/tro-ly")).status()).toBe(403);
      const st = await sv.get("/api/tro-ly");
      expect(st.status()).toBe(200);
      expect(st.headers()["cache-control"]).toContain("no-store");
      expect((await st.json()).data.enabled).toBe(true);
    } finally {
      await Promise.all([anon.dispose(), gv.dispose(), sv.dispose()]);
    }
  });
});
