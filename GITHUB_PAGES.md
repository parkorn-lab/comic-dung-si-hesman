# Comic Vuuf · Kho truyện tĩnh

Trang dùng phong cách của Comic Vuuf: tím, vàng chanh, nền kem và viền truyện tranh.
Danh mục lấy trực tiếp từ `series.json` hoặc `catalog.json`, `chapter.json` và ảnh trong các thư mục tập.
Không cần cơ sở dữ liệu, Next.js, dependency JavaScript hoặc cài package.

## Đưa lên GitHub Pages

1. Push **toàn bộ nội dung thư mục repo này**, gồm `.github/`, `scripts/`, `site/`,
   `tests/`, `package.json` và các thư mục truyện lên nhánh `main` của repo GitHub.
2. Trong repo GitHub, vào **Settings → Pages → Build and deployment → Source**,
   chọn **GitHub Actions**.
3. Trong **Actions**, chọn **Build và triển khai Comic Vuuf**, bấm **Run workflow**
   nếu lần chạy do push xảy ra trước khi bật Pages. Các lần push lên `main` sau đó
   tự chạy kiểm tra, build và deploy.
4. Mở liên kết trong environment `github-pages`, thường có dạng
   `https://<tài-khoản>.github.io/<tên-repo>/`.

Workflow không yêu cầu PAT hoặc secret riêng; dùng quyền Pages của `GITHUB_TOKEN`.
Nếu đổi nhánh chính, sửa `on.push.branches` trong `.github/workflows/pages.yml`.
Không push thư mục `dist/`; Actions tạo lại từ nội dung repo mỗi lần triển khai.

## Khi Actions xanh nhưng trang gốc báo 404

Nếu đồng thời có `Build và triển khai Comic Vuuf` và `pages build and deployment`
chạy mỗi lần push, kiểm tra **Settings → Pages → Build and deployment → Source**
và chọn **GitHub Actions**. Luồng build từ nhánh có thể chạy sau rồi thay thế bản
`dist/` bằng nội dung gốc của repo. Dấu hiệu: `/site/` mở được nhưng trang gốc và
`/catalog.json` trả 404.

Sau khi đổi Source, vào **Actions → Build và triển khai Comic Vuuf → Run workflow**
trên nhánh `main`. Repo đã có workflow, không cần tạo thêm workflow mẫu hoặc push
`dist/`. Đợi cả hai job `build` và `deploy` thành công rồi mở lại URL trang gốc.

Cảnh báo `Node.js 20 is deprecated` là cảnh báo runtime của Actions. Workflow
hiện dùng `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5` để
chuyển các Actions Pages sang Node.js 24; `setup-node` chỉ chọn Node cho bước
build, không thay runtime bên trong Actions khác.

## Ảnh lớn và cách triển khai

Kho ảnh hiện tại vượt giới hạn dung lượng website GitHub Pages. Vì vậy `dist/`
chỉ chứa HTML/CSS/JS, mục lục và manifest từng tập; **không chép ảnh, PDF, Python,
metadata nguồn, `.git` hoặc tệp cấu hình cục bộ vào artifact Pages**.

Trên Actions, ảnh dùng URL dạng:

```text
https://raw.githubusercontent.com/<owner>/<repo>/<commit>/<bộ-truyện>/<tập>/<ảnh>
```

Ảnh lấy từ chính repo tại commit được build. Thư viện hiển thị mọi tập có ít
nhất một ảnh; thư mục tập trống được báo trong log build và không có link đọc.
Thêm truyện/tập rồi push để cập nhật mục lục. Không có khẳng định rằng tập có
ảnh là tập đầy đủ so với bản gốc.

**Chế độ raw mặc định yêu cầu repo public để người đọc tải được ảnh.** Bật Pages
cho repo private không khiến các URL raw private đọc được. Git LFS pointer không
phải ảnh và chưa được hỗ trợ bởi trang này; không dùng LFS cho thư mục ảnh khi
giữ chế độ raw. Raw GitHub có thể bị giới hạn request và không phải dịch vụ CDN
được bảo đảm. Nút thử lại xuất hiện khi ảnh tải lỗi.

Nếu sau này dùng kho ảnh HTTPS khác có cùng cấu trúc thư mục, đặt biến repository
Actions `MEDIA_BASE_URL`; workflow đã truyền biến này vào bước build. Để trống
biến thì dùng raw GitHub mặc định. Không đưa thông tin đăng nhập vào URL.

Tham khảo [workflow Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
và [giới hạn Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## Build và xem thử trên máy

Cần Node.js 22 trở lên. Từ thư mục gốc repo:

```powershell
pnpm test
pnpm build
pnpm preview
```

Mở `http://127.0.0.1:4173`. Build local sử dụng `/_media/`; preview server chỉ
phục vụ giao diện trong `dist/` và ảnh từ các thư mục truyện, không phục vụ `.git`
hoặc tệp ẩn. Không mở `dist/index.html` bằng `file://` vì trình đọc tải JSON qua
HTTP. Có thể chạy trực tiếp `node scripts/build.mjs` và `node scripts/preview.mjs`
nếu máy chưa có pnpm; không cần cài thư viện.

Build xuất thống kê ở `dist/build-report.json`. Các kiểm tra build dùng fixture
tạm; không thay đổi ảnh/metadata truyện. Chạy build lại sau test trước khi preview.

## Chức năng

- Danh mục, tìm tên truyện/tác giả không dấu, tìm tập.
- Ghi tác giả, nguồn và số tập/trang từ dữ liệu thực có.
- Đọc từng trang hoặc cuộn dọc theo từng đợt 12 ảnh, tải thêm khi cần.
- Chọn tập/trang, tập trước/sau, phím trái/phải theo chiều đọc của từng bộ.
- Tiến độ trong localStorage của trình duyệt; liên kết chia sẻ có số trang.
- Giao diện responsive, điều hướng bàn phím và thông báo khi ảnh tải lỗi.

Đây là trình đọc online; không có tải offline hoặc đồng bộ tài khoản.

## Thêm truyện có catalog.json

Đặt thư mục truyện ngay trong repo, ngang hàng với `dung-si-hesman/`.
Build đọc tên truyện/tác giả/mô tả từ `catalog.json`, ghép từng chương bằng
`slug` hoặc `id`, giữ `title`, `number` và sắp theo `sortKey` khi có.
`series.json` bổ sung hoặc ghi đè trường tương ứng; `chapter.json` ưu tiên
so với thông tin chương trong catalog. Build giữ nguyên catalog và ảnh nguồn.

Jindo ở `duong-dan-den-khung-thanh/`: 69 tập, 8.360 ảnh WebP. File `series.json`
bổ sung chiều đọc phải sang trái, bố cục trang sách, ngôn ngữ và ghi công.
Push cả thư mục này cùng bản sửa `scripts/build.mjs`, `tests/` và tài liệu để
workflow tạo lại mục lục/manifest. Ảnh dùng raw URL theo commit; artifact Pages
chỉ chứa giao diện và JSON, không chứa 1,40 GiB ảnh Jindo.
