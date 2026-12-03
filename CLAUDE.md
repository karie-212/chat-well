# Chat-Well

Chat nhóm realtime nhiều workspace. Java 21, Spring Boot 3.5 (WebSocket STOMP), PostgreSQL 16, Redis, MinIO, React + Vite + Tailwind.

## Nguồn sự thật
- Database: `docs/schema.md`. Khi prompt hoặc code mâu thuẫn với file này, file này thắng.
- Kế hoạch từng phase nằm trong prompt tôi đưa mỗi phiên.

## Quy tắc cứng
- Code theo module nghiệp vụ (web, application, domain, infra). Không interface + Impl khi chỉ có một cài đặt.
- DTO là record. Không dùng Lombok cho entity có quan hệ.
- Schema chỉ đổi bằng Flyway, `ddl-auto=validate`. Không sửa migration đã chạy. Hỏi tôi trước khi đổi schema.
- Thứ tự tin nhắn dựa vào `seq` tăng nguyên tử theo kênh, không dùng thời gian để sắp xếp.
- Mọi lệnh gửi phải idempotent theo `client_msg_id`.
- Kiểm tra quyền ở SUBSCRIBE và SEND, không tin dữ liệu client gửi lên.
- Chỉ phát sự kiện realtime sau khi transaction commit; thông báo và push đi qua outbox.
- Không log nội dung tin nhắn, secret hay token. Secret đọc từ biến môi trường.
- Mỗi quy tắc nghiệp vụ có test; viết test trước, chạy bằng Testcontainers.

## Cách làm việc
- Một phase một phiên. Không thêm tính năng ngoài phase hiện tại.
- Phần nghiệp vụ cốt lõi (gửi tin, đồng bộ sau nối lại, fan-out, outbox) do tôi viết tay; Claude viết test, boilerplate, review.
- Thông điệp commit ngắn, tiếng Anh, dạng `type: summary` (feat, fix, test, refactor, chore, docs). Không ghi số phase, không thêm Co-Authored-By hay attribution.
- Thư mục `..\secure-shop` là dự án cũ của tôi, chỉ để tham khảo cấu hình JWT, OAuth2, Tailwind, Vite. Đọc lấy ý, không sao chép nguyên file.

## Chế độ học (bắt buộc)
- Trước khi viết code của mỗi phase: trình bày kế hoạch (file nào, thứ tự, vì sao) và chờ tôi duyệt.
- Làm từng bước nhỏ, mỗi bước xong dừng lại, giải thích: đoạn này làm gì, vì sao chọn cách này, cách khác tệ ở đâu.
- Khi dùng khái niệm mới (transaction isolation, STOMP, outbox, SKIP LOCKED...), giải thích ngắn bằng ví dụ cụ thể trước khi dùng.
- Cuối phase tạo `docs/learn/phase-N.md`: sơ đồ mermaid, giải thích quyết định, bảng "quy tắc → lỗi nó chặn", 8 câu hỏi tự kiểm tra, đáp án để cuối file.
- Nếu không chắc, nói thẳng là không chắc; không đoán rồi viết như thể chắc chắn.

## Cấu trúc thư mục
```text
chat-well/
  backend/src/main/java/vn/chatwell/
    identity/ workspace/ channel/ messaging/ file/ notification/ moderation/ shared/
  backend/src/main/resources/db/migration/   V1 ... V9
  frontend/src/
    features/   auth, workspace, channel, chat, thread, search, files, notification, admin
    shared/     ws client, api client, ui, hooks
  docs/         schema.md, learn/
  docker-compose.yml   .github/workflows/ci.yml   k6/
```

## Lệnh
- Chạy: `docker compose up -d` rồi `./mvnw spring-boot:run`
- Test: `./mvnw verify`
- Frontend: `npm run dev`, `npm run lint`, `npm run test`