import { describe, expect, it } from "vitest";
import { htmlToText, sanitizeHtml } from "../../scripts/crawl/sanitize";
import {
  decodeCfEmail,
  facultiesFromMenu,
  makeExcerpt,
  parseArticle,
  parseCategoryList,
  parseFooter,
  parseMajorsTable,
  parseMenu,
  parseProgramsTable,
  splitTitleTag,
  toIsoDate,
} from "../../scripts/crawl/parse";
import { slugify } from "@/lib/slug";

const BASE = "https://phongdaotao.ntt.edu.vn";

// HTML mẫu do nhóm tự soạn, mô phỏng cấu trúc trang gốc đã khảo sát (không sao chép nội dung thật)
const MENU_HTML = `
<ul class="menu_news">
  <li><a href="/">Trang chủ</a></li>
  <li><a href="#">Thông báo <i class="fa fa-sort-desc"></i></a>
    <ul>
      <li><a href="/sinh-vien/dm-tin-tuc/dao-tao.html">Đ&#224;o tạo</a></li>
      <li><a href="/sinh-vien/dm-tin-tuc/hoc-phi.html">Học ph&#237;</a></li>
    </ul>
  </li>
  <li><a href="#">Khoa/ Viện</a>
    <ul>
      <li><a href="#">Khoa</a>
        <ul><li><a href="https://cntt.ntt.edu.vn/">Khoa C&#244;ng nghệ th&#244;ng tin</a></li></ul>
      </li>
      <li><a href="#">Viện</a>
        <ul><li><a href="https://nei.ntt.edu.vn/">Viện E-learning</a></li></ul>
      </li>
      <li><a href="#">Trung tâm</a>
        <ul><li><a href="https://ttth.ntt.edu.vn/">Trung tâm Tin học</a></li></ul>
      </li>
    </ul>
  </li>
</ul>`;

describe("tiện ích chuỗi", () => {
  it("toIsoDate: dd/mm/yyyy → ISO múi giờ +07:00", () => {
    expect(toIsoDate("- 04/11/2026")).toBe("2026-11-04T00:00:00+07:00");
    expect(toIsoDate("3/8/2026 - Lượt xem: 10")).toBe("2026-08-03T00:00:00+07:00");
  });

  it("toIsoDate: chuỗi sai trả null", () => {
    expect(toIsoDate("")).toBeNull();
    expect(toIsoDate("32/13/2026")).toBeNull();
  });

  it("splitTitleTag: tách tiền tố [THÔNG BÁO] và viết hoa chữ đầu", () => {
    expect(splitTitleTag("[THÔNG BÁO] về việc nghỉ lễ")).toEqual({
      tag: "THÔNG BÁO",
      title: "Về việc nghỉ lễ",
    });
    expect(splitTitleTag("Học phí khóa 2022")).toEqual({ tag: null, title: "Học phí khóa 2022" });
  });

  it("slugify: bỏ dấu tiếng Việt, kể cả chữ đ", () => {
    expect(slugify("Khoa Công nghệ thông tin")).toBe("khoa-cong-nghe-thong-tin");
    expect(slugify("Viện Đào tạo Quốc tế NTT")).toBe("vien-dao-tao-quoc-te-ntt");
  });

  it("decodeCfEmail: giải mã email Cloudflare, chuỗi rác trả null", () => {
    // "a@b.vn" mã hóa với khóa 0x2a
    const key = 0x2a;
    const hex =
      key.toString(16) +
      [..."a@b.vn"].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");
    expect(decodeCfEmail(hex)).toBe("a@b.vn");
    expect(decodeCfEmail("zz")).toBeNull();
  });

  it("makeExcerpt: cắt ở ranh giới từ và thêm dấu …", () => {
    const text = "một hai ba bốn năm sáu bảy tám chín mười ".repeat(10).trim();
    const excerpt = makeExcerpt(text, 50);
    expect(excerpt.length).toBeLessThanOrEqual(51);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(makeExcerpt("ngắn", 50)).toBe("ngắn");
  });
});

describe("sanitizeHtml — chống XSS theo allowlist", () => {
  it("xóa script, iframe, thuộc tính on* và style", () => {
    const out = sanitizeHtml(
      `<p style="color:red" onclick="alert(1)">Xin chào</p><script>alert(1)</script><iframe src="x"></iframe>`,
      BASE,
    );
    expect(out).toBe("<p>Xin chào</p>");
  });

  it("chặn link javascript:, giữ chữ; link hợp lệ được tuyệt đối hóa + rel an toàn", () => {
    const out = sanitizeHtml(`<p><a href="javascript:alert(1)">bấm</a> <a href="/a.html">ok</a></p>`, BASE);
    expect(out).not.toContain("javascript");
    expect(out).toContain("bấm");
    expect(out).toContain(`href="${BASE}/a.html"`);
    expect(out).toContain(`rel="noopener noreferrer nofollow"`);
  });

  it("bóc thẻ không cho phép (span/font), đổi div thành p, bỏ đoạn rỗng", () => {
    const out = sanitizeHtml(`<div><span><font>Nội dung</font></span></div><p>&nbsp;</p>`, BASE);
    expect(out).toBe("<p>Nội dung</p>");
  });

  it("giữ ảnh base64 dạng raster, chặn data:image/svg+xml (SVG có thể chứa script)", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const svg = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    const out = sanitizeHtml(`<p><img src="${png}"><img src="${svg}"></p>`, BASE);
    expect(out).toContain(png);
    expect(out).not.toContain("svg");
  });

  it("htmlToText: gộp khoảng trắng giữa các đoạn", () => {
    expect(htmlToText("<p>Một</p><p>Hai<br>Ba</p>")).toBe("Một Hai Ba");
  });
});

describe("menu & khoa/viện", () => {
  it("parseMenu: dựng cây menu, giải mã entity, '#' → url null", () => {
    const menu = parseMenu(MENU_HTML, BASE);
    expect(menu.map((m) => m.label)).toEqual(["Trang chủ", "Thông báo", "Khoa/ Viện"]);
    expect(menu[1].url).toBeNull();
    expect(menu[1].children[0]).toEqual({
      label: "Đào tạo",
      url: `${BASE}/sinh-vien/dm-tin-tuc/dao-tao.html`,
      children: [],
    });
  });

  it("facultiesFromMenu: phân loại khoa / viện", () => {
    const faculties = facultiesFromMenu(parseMenu(MENU_HTML, BASE));
    expect(faculties).toEqual([
      {
        slug: "khoa-cong-nghe-thong-tin",
        name: "Khoa Công nghệ thông tin",
        type: "khoa",
        website: "https://cntt.ntt.edu.vn/",
      },
      { slug: "vien-e-learning", name: "Viện E-learning", type: "vien", website: "https://nei.ntt.edu.vn/" },
      {
        slug: "trung-tam-tin-hoc",
        name: "Trung tâm Tin học",
        type: "trung-tam",
        website: "https://ttth.ntt.edu.vn/",
      },
    ]);
  });
});

describe("footer", () => {
  it("đọc hotline, ghi chú, địa chỉ các cơ sở", () => {
    const html = `<footer>
      <div><i class="fa fa-home"></i><p>Phòng A<br>Trường B</p></div>
      <div><i class="fa fa-phone"></i><p>Hotline: <strong>1900 0000</strong><br>Phím 2 — CS chính</p></div>
      <div><i class="fa fa-map-marker"></i><p><strong>Cơ sở chính</strong><br>1 Đường X,<br>P. Y, TP. HCM</p></div>
      <a href="https://www.facebook.com/abc">fb</a>
    </footer>`;
    const { contact, campuses } = parseFooter(html);
    expect(contact.unit).toEqual(["Phòng A", "Trường B"]);
    expect(contact.hotline).toBe("1900 0000");
    expect(contact.hotlineNotes).toEqual(["Phím 2 — CS chính"]);
    expect(contact.facebook).toBe("https://www.facebook.com/abc");
    expect(campuses).toEqual([{ name: "Cơ sở chính", address: "1 Đường X, P. Y, TP. HCM" }]);
  });
});

describe("danh sách tin theo chuyên mục", () => {
  const html = `
    <div class="block_news"><div class="block_body">
      <div class="item"><div class="text_content">
        <h3 class="title"><a href="/sinh-vien/tin-tuc/tin-a.html" title="[TH&#212;NG B&#193;O] Tin A">x</a></h3>
        <div><span class="date">04/11/2026</span></div>
      </div></div>
      <div class="item"><div class="text_content">
        <h3 class="title"><a href="/sinh-vien/tin-tuc/tin-a.html" title="Trùng">x</a></h3>
      </div></div>
    </div></div>
    <div class="aside_news"><div class="block_news"><div class="item"><div class="text_content">
      <a href="/sinh-vien/tin-tuc/lien-quan.html" title="Tin liên quan">x</a>
    </div></div></div></div>
    <span class="pagination-span-summary">Từ 1 - 10 trên 1.325 dòng</span>`;

  it("lấy tin ở khối chính, bỏ trùng, bỏ cột 'Tin liên quan', đọc tổng số", () => {
    const { items, total } = parseCategoryList(html, BASE);
    expect(items).toEqual([
      {
        title: "[THÔNG BÁO] Tin A",
        url: `${BASE}/sinh-vien/tin-tuc/tin-a.html`,
        publishedAt: "2026-11-04T00:00:00+07:00",
      },
    ]);
    expect(total).toBe(1325);
  });
});

describe("chi tiết bài viết", () => {
  const url = `${BASE}/sinh-vien/tin-tuc/tin-a.html`;
  const html = `
    <div class="news_detail">
      <div class="head"><h1 class="title"> [THÔNG BÁO] Tin A </h1>
      <div class="date">03/08/2026 - Lượt xem: 7.319</div></div>
      <div class="content">
        <p>Nh&agrave; trường th&ocirc;ng b&aacute;o.</p>
        <p><img src="/Media/anh.jpg"></p>
        <div><b>Tập tin đính kèm</b></div><br/>
        <a href="https://media.ntt.edu.vn/Media/tb-232.pdf">Tải về</a> -----
        <a href="/FileManager/ViewFileOnline?filePath=https://media.ntt.edu.vn/Media/tb-232.pdf&fileName=TB 232.pdf">Xem</a>
      </div>
    </div>`;

  it("đọc tiêu đề, ngày, lượt xem, ảnh; tách file đính kèm ra khỏi nội dung", () => {
    const article = parseArticle(html, url)!;
    expect(article.rawTitle).toBe("[THÔNG BÁO] Tin A");
    expect(article.publishedAt).toBe("2026-08-03T00:00:00+07:00");
    expect(article.views).toBe(7319);
    expect(article.images).toEqual([`${BASE}/Media/anh.jpg`]);
    expect(article.attachments).toEqual([
      // tên lấy từ tham số fileName của link "Xem" (đẹp hơn tên file trong URL)
      { name: "TB 232.pdf", url: "https://media.ntt.edu.vn/Media/tb-232.pdf" },
    ]);
    expect(article.contentHtml).not.toContain("Tập tin đính kèm");
    expect(article.contentHtml).not.toContain("ViewFileOnline");
    expect(article.text).toBe("Nhà trường thông báo.");
  });

  it("đổi <input type=image> thành <img>; ưu tiên tên file từ tham số fileName", () => {
    const html = `<div class="news_detail"><h1 class="title">T</h1><div class="content">
      <p><input type="image" src="/Media/tb.jpg" width="700"></p>
      <a href="https://media.ntt.edu.vn/x.pdf">Tải về</a>
      <a href="/FileManager/ViewFileOnline?filePath=https://media.ntt.edu.vn/x.pdf&fileName=Thông báo 241.pdf">Xem</a>
    </div></div>`;
    const article = parseArticle(html, url)!;
    expect(article.images).toEqual([`${BASE}/Media/tb.jpg`]);
    expect(article.contentHtml).not.toContain("input");
    expect(article.attachments).toEqual([{ name: "Thông báo 241.pdf", url: "https://media.ntt.edu.vn/x.pdf" }]);
  });

  it("trang không phải bài viết → null", () => {
    expect(parseArticle("<div>trang khác</div>", url)).toBeNull();
  });
});

describe("bảng ngành & CTĐT", () => {
  it("parseMajorsTable: chỉ lấy dòng có mã ngành 7 chữ số, bỏ trùng", () => {
    const html = `<div class="news_detail"><div class="content"><table>
      <tr><td>STT</td><td>Mã ngành</td><td>Tên</td><td>English</td></tr>
      <tr><td>1</td><td> 7480201 </td><td>Công nghệ thông tin</td><td>Information Technology</td></tr>
      <tr><td>2</td><td>7480201</td><td>Trùng</td><td>Dup</td></tr>
    </table></div></div>`;
    expect(parseMajorsTable(html)).toEqual([
      { code: "7480201", name: "Công nghệ thông tin", nameEn: "Information Technology" },
    ]);
  });

  it("parseMajorsTable: bỏ qua khối <style> nằm trong ô (bảng dán từ Excel)", () => {
    const style = `<style><!--td {border: 1px solid #ccc;}--></style>`;
    const html = `<div class="news_detail"><div class="content"><table>
      <tr><td>1</td><td>${style}7340301</td><td>${style}Kế toán</td><td>${style}Accounting</td></tr>
    </table></div></div>`;
    expect(parseMajorsTable(html)).toEqual([{ code: "7340301", name: "Kế toán", nameEn: "Accounting" }]);
  });

  it("parseProgramsTable: tách chuyên ngành, đọc link, dòng gộp ô kế thừa mã + tên", () => {
    const link = (id: string) => `<a href="https://drive.google.com/file/d/${id}/view">Xem tại đây</a>`;
    const html = `<div class="news_detail"><div class="content"><table>
      <tr><td>9</td><td>7510205</td><td>CNKT ô tô</td><td>- Ô tô (Cử nhân);<br>- Ô tô điện (Kỹ sư).</td>
          <td>Automotive</td><td>${link("q")}</td><td>${link("c")}</td><td>${link("m")}</td></tr>
      <tr><td>10</td><td>Ô tô (Kỹ sư 2)</td><td>Automotive</td><td>${link("q2")}</td><td>${link("c2")}</td><td>${link("m2")}</td></tr>
    </table></div></div>`;
    const programs = parseProgramsTable(html, BASE);
    expect(programs).toHaveLength(2);
    expect(programs[0]).toMatchObject({
      code: "7510205",
      name: "CNKT ô tô",
      specializations: ["Ô tô (Cử nhân)", "Ô tô điện (Kỹ sư)"],
      curriculumUrl: "https://drive.google.com/file/d/c/view",
    });
    expect(programs[1]).toMatchObject({
      code: "7510205",
      name: "CNKT ô tô",
      specializations: ["Ô tô (Kỹ sư 2)"],
      decisionUrl: "https://drive.google.com/file/d/q2/view",
    });
  });
});
