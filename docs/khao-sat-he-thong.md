# Khảo sát hệ thống hiện tại — nội dung cho Chương 2

> Hệ thống tham chiếu: Cổng thông tin Phòng Quản lý Đào tạo, Trường ĐH Nguyễn Tất Thành — https://phongdaotao.ntt.edu.vn
> Thời điểm khảo sát: 09/11/2026. Phương pháp: đọc mã HTML của các trang công khai bằng script `scripts/crawl-ntt.ts` (77 trang). Số liệu thô nằm trong `data/ntt/site.json` và `data/ntt/news.json`.
> Phạm vi: chỉ phần **công khai**. Các chức năng cần đăng nhập (đăng ký học phần, thời khóa biểu, kết quả học tập) chưa khảo sát được. Khi có ảnh chụp trong `docs/khao-sat/`, bổ sung vào mục 2.4.

## 1. Tổng quan
Cổng là trang tin của Phòng Quản lý Đào tạo. Người dùng chính là sinh viên, ngoài ra có tân sinh viên, phụ huynh và người quan tâm tuyển sinh. Truy cập địa chỉ gốc `/` thì trang **tự chuyển sang trang đăng nhập sinh viên** (`/sinh-vien-dang-nhap.html`). Trang này vừa có form đăng nhập vừa có các khối tin tức.

## 2. Sơ đồ chức năng

```mermaid
flowchart TD
  A[Cổng Phòng Quản lý Đào tạo] --> B[Trang đăng nhập + tin tức]
  A --> C[Giới thiệu]
  A --> D[Thông báo — 7 chuyên mục]
  A --> E[Chương trình giáo dục — 8 mục]
  A --> F[Văn bản, quy định — 4 nhóm]
  A --> G[Sinh viên — 6 mục]
  A --> H[Khoa/Viện — 23 đơn vị]
  B --> B1[Đăng nhập: mã SV + mật khẩu + captcha hình ảnh]
  D --> D1[Danh sách tin, phân trang 10 tin/trang]
  D1 --> D2[Chi tiết tin: tiêu đề, ngày, lượt xem, nội dung, PDF đính kèm]
  E --> E1[Bảng ngành + link PDF Google Drive]
  G --> G1[Tra cứu thông tin]
  G --> G2[LMS, Thư viện, Việc làm — website khác]
  H --> H1[Link ra website riêng của từng khoa]
```

### 2.1 Cấu trúc menu (trích từ `site.json`)
| Mục | Mục con | Ghi chú |
|---|---|---|
| Trang chủ | — | chuyển hướng tới trang đăng nhập |
| Giới thiệu | Phòng Quản lý Đào tạo, Website cũ | website cũ là tên miền khác |
| Thông báo | Đào tạo, Lịch học-lịch thi, Tân sinh viên, Học phí, Học vụ, Tốt nghiệp, Công tác sinh viên | trang chủ có thêm khối "Tuyển sinh" |
| Chương trình giáo dục | Tiến độ đào tạo, Danh mục ngành, Chuẩn đầu ra, CTĐT, Liên kết quốc tế, Đề án mở ngành, Đề án đào tạo từ xa, Giáo trình | đều là chuyên mục bài viết |
| Văn bản, quy định | NTTU, Bộ GDĐT, Chính phủ, Luật | |
| Sinh viên | Tra cứu thông tin, Học-thi trực tuyến, Cẩm nang, Thư viện, Biểu mẫu, Thực tập-việc làm | 3/6 mục dẫn ra website khác |
| Khoa/Viện | 19 khoa · 2 viện · 2 trung tâm | mỗi đơn vị là link ra website riêng |

### 2.2 Số lượng tin theo chuyên mục (trên trang gốc)
| Chuyên mục | Số tin |
|---|---:|
| Đào tạo | 1.325 |
| Tốt nghiệp | 119 |
| Công tác sinh viên | 64 |
| Học vụ | 33 |
| Lịch học, lịch thi | 11 |
| Học phí | 11 |
| Tân sinh viên | 10 |
| Tuyển sinh | 7 |

### 2.3 Đặc điểm nội dung (mẫu 48 tin, 6 tin mới nhất mỗi chuyên mục)
- **24/48 tin (50%)** có file đính kèm (PDF trên `media.ntt.edu.vn`). Nội dung chính nằm trong PDF, phần thân tin thường chỉ có một câu kiểu "Nhà trường ban hành thông báo số …".
- Một số tin đăng **ảnh chụp văn bản** thay vì chữ: ảnh base64 nhúng thẳng vào HTML, hoặc thẻ `<input type="image">`.
- 16/48 tin mẫu là từ 2021–2023, nghĩa là các chuyên mục ít tin (Học phí, Lịch học, Tuyển sinh) gần như không được cập nhật.
- Lượt xem trung bình khoảng **11.700**/tin, cao nhất khoảng **128.600**. Sinh viên thực sự dùng cổng này để nhận thông báo.
- CTĐT khóa 2025: bảng 76 dòng (ngành → chuyên ngành). Mỗi dòng có **3 link Google Drive** (quyết định, CTĐT, bản mô tả). Không có danh sách học phần dạng dữ liệu.

### 2.4 Chức năng sau đăng nhập
*(Chờ ảnh chụp màn hình của Minh trong `docs/khao-sat/` — đăng ký học phần, thời khóa biểu, kết quả học tập.)*
Ghi nhận từ phần công khai: trang tin **không có lối vào trực tiếp** tới đăng ký học phần, thời khóa biểu hay kết quả học tập. Thông báo đợt đăng ký và lịch học chỉ được đăng dưới dạng bài viết kèm PDF.

## 3. Ưu điểm
1. **Nội dung đầy đủ, chính thống:** tập trung mọi thông báo đào tạo, có lịch sử nhiều năm (Đào tạo có hơn 1.300 tin).
2. **Phân loại chuyên mục rõ** theo nghiệp vụ (học phí, học vụ, tốt nghiệp…), có badge tin mới.
3. **Minh bạch:** công bố công khai danh mục ngành, CTĐT, chuẩn đầu ra, văn bản quy định.
4. **Liên kết hệ sinh thái:** dẫn tới LMS, thư viện, việc làm, website các khoa.
5. Có hiển thị lượt xem và tin liên quan ở trang chi tiết.

## 4. Hạn chế
| # | Hạn chế | Bằng chứng | Ảnh hưởng |
|---|---|---|---|
| H1 | Cổng tin **tách rời** chức năng học vụ (ĐKHP, TKB, kết quả) | menu không có lối vào; lịch chỉ nằm trong bài viết | sinh viên phải qua nhiều hệ thống, dễ bỏ lỡ hạn |
| H2 | Thông tin quan trọng nằm trong **PDF/ảnh**, không phải dữ liệu | 50% tin có PDF; CTĐT 100% là link Drive; có tin chỉ là ảnh | không tìm kiếm, lọc hay cá nhân hóa được; khó đọc trên điện thoại; người khiếm thị không đọc được |
| H3 | **Không có tìm kiếm** toàn văn, chỉ có phân trang | trang chuyên mục chỉ có `?page=&pageSize=` | tìm tin cũ trong 1.325 tin rất khó |
| H4 | **Captcha hình ảnh** khi đăng nhập | `/WebCommon/GetCaptcha` trên trang đăng nhập | bất tiện, nhất là trên điện thoại; kém thân thiện với người khiếm thị |
| H5 | CTĐT **không thể hiện quan hệ học phần** (học kỳ, tín chỉ, tiên quyết) | chỉ có file PDF | sinh viên tự dò khi lập kế hoạch học tập |
| H6 | Mã nguồn trang nặng, khó bảo trì | bảng dán từ Excel, mỗi ô `<td>` có một khối `<style>`; style inline ở footer | tải chậm, khó đổi giao diện |
| H7 | Nhiều mục dẫn ra **website khác** | 3/6 mục "Sinh viên", 23/23 khoa/viện | trải nghiệm rời rạc, không đồng bộ giao diện |
| H8 | Thông tin **cũ không được đánh dấu** | tin 2021 vẫn trong top chuyên mục Học phí, Tuyển sinh | dễ gây nhầm lẫn |

## 5. So sánh hệ thống tham chiếu ↔ hệ thống đề xuất (Ntt.site)

| Tiêu chí | Hệ thống tham chiếu | Ntt.site (đề xuất) | Khắc phục |
|---|---|---|---|
| Phạm vi | Chỉ tin tức, văn bản | **Một cổng duy nhất:** tin tức + ĐKHP + TKB + kết quả + CTĐT | H1, H7 |
| Sau đăng nhập | Không cá nhân hóa | Khu riêng theo vai trò: sinh viên / giảng viên / Phòng Đào tạo | H1 |
| Đợt đăng ký | Bài viết kèm PDF | Dữ liệu: thời gian mở/đóng, đếm ngược, trạng thái trên trang chủ | H2 |
| Thời khóa biểu | Thông báo / PDF | Lưới tuần tương tác, màu theo học phần; dạng danh sách trên điện thoại | H2 |
| CTĐT | Link PDF Google Drive | Cây theo học kỳ: tín chỉ, tiên quyết, tiến độ của từng sinh viên; vẫn giữ link bản chính thức | H2, H5 |
| Đăng ký học phần | (hệ thống khác) | Kiểm tra 6 luật **trước khi gửi**, xem trước TKB, giao dịch nguyên tử chống vượt sĩ số | H1 |
| Tìm kiếm tin | Không có | Tìm theo tiêu đề + lọc chuyên mục, badge "Mới" | H3 |
| Tin cũ | Không phân biệt | Hiển thị ngày rõ, sắp xếp theo thời gian, badge "Mới" ≤ 7 ngày | H8 |
| Đăng nhập | Captcha hình ảnh | Rate limit + khóa tạm sau nhiều lần sai | H4 |
| Điện thoại | Bố cục desktop, PDF khó đọc | Responsive, khu sinh viên mobile-first | H2 |
| Khả năng tiếp cận | Ảnh không có chữ thay thế | Chuẩn WCAG AA, dùng được bằng bàn phím, có nhãn ARIA | H2, H4 |
| Kỹ thuật | HTML inline style, bảng dán Excel | Next.js + design token, component tái sử dụng | H6 |

**Giữ lại từ hệ thống tham chiếu:** cấu trúc menu và chuyên mục (người dùng đã quen), nội dung tin thật (kèm nguồn và nút "Xem bài gốc"), danh sách khoa/ngành, link CTĐT chính thức.

## 6. Kết luận khảo sát
Hệ thống hiện tại làm tốt vai trò **kênh phát hành thông báo**. Tuy nhiên dữ liệu học vụ được trình bày dưới dạng *văn bản*, không phải *dữ liệu có cấu trúc*, và tách rời khỏi các chức năng học vụ. Ntt.site giữ nguyên nội dung và nghiệp vụ của trường, đồng thời chuyển các thông tin cốt lõi (đợt đăng ký, lịch học, CTĐT, kết quả) thành dữ liệu tương tác trong **một cổng thống nhất, cá nhân hóa theo vai trò**.
