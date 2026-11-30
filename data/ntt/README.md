# data/ntt — Dữ liệu của Trường ĐH Nguyễn Tất Thành

Nguồn: cổng Phòng Quản lý Đào tạo — https://phongdaotao.ntt.edu.vn (chỉ trang **công khai**).
Kiểu dữ liệu: `src/types/ntt-data.ts`. Seed (`backend/app/seed/__main__.py`, `npm run seed`) đọc từ thư mục này.

| File | Nội dung | Nguồn gốc |
|---|---|---|
| `site.json` | menu, liên hệ, cơ sở, chuyên mục tin (kèm tổng số tin trên trang gốc), quan sát kỹ thuật | crawl |
| `news.json` | 48 tin (6 tin × 8 chuyên mục), HTML đã làm sạch, file đính kèm, `sourceUrl` | crawl |
| `faculties.json` | 19 khoa, 2 viện, 2 trung tâm (tên + website) | crawl (menu) |
| `majors.json` | danh mục ngành trình độ đại học (mã 7 số, tên VN/EN) | crawl |
| `programs.json` | bảng CTĐT khóa mới nhất: ngành → chuyên ngành → link QĐ/CTĐT/bản mô tả | crawl |
| `regulations.json` | danh sách văn bản, quy định (tiêu đề, ngày, link gốc) | crawl |
| `curriculum-7480103.json` | CTĐT Kỹ thuật phần mềm theo học kỳ | **mô phỏng** |
| `curriculum-7480201.json` | CTĐT Công nghệ thông tin theo học kỳ | **mô phỏng** |

Ảnh minh họa của tin: `public/images/tin-tuc/`.

## Lưu ý
- **CTĐT chi tiết là dữ liệu mô phỏng.** Trang gốc chỉ công bố CTĐT dạng PDF trên Google Drive, nên danh sách học phần, tín chỉ và tiên quyết do nhóm tự soạn để demo và test luật đăng ký. Mỗi file có `officialUrl` trỏ về CTĐT chính thức.
- Không có dữ liệu cá nhân. Script tự bỏ qua bài có dấu hiệu chứa mã số sinh viên (≥ 3 dãy 10 chữ số).
- Cập nhật dữ liệu: `npm run crawl` (dùng cache `.cache/ntt/`), hoặc `npm run crawl -- --refresh` để tải mới.
