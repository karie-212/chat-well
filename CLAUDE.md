\# Ghost



Chat nhóm realtime nhiều workspace. Java 21, Spring Boot 3.5 (WebSocket STOMP), PostgreSQL, Redis, MinIO, React + Vite + Tailwind.



\## Quy tắc cứng

\- Code theo module nghiệp vụ (web, application, domain, infra). Không interface + Impl khi chỉ có một cài đặt.

\- DTO là record. Không dùng Lombok cho entity có quan hệ.

\- Schema chỉ đổi bằng Flyway, `ddl-auto=validate`. Không sửa migration đã chạy.

\- Thứ tự tin nhắn dựa vào `seq` tăng nguyên tử theo kênh, không dùng thời gian để sắp xếp.

\- Mọi lệnh gửi phải idempotent theo `client\_msg\_id`.

\- Kiểm tra quyền ở SUBSCRIBE và SEND, không tin dữ liệu client gửi lên.

\- Chỉ phát sự kiện realtime sau khi transaction commit; thông báo và push đi qua outbox.

\- Không log nội dung tin nhắn, secret hay token. Secret đọc từ biến môi trường.

\- Mỗi quy tắc nghiệp vụ có test; viết test trước, chạy bằng Testcontainers.



\## Cách làm việc

\- Một phase một phiên. Hỏi trước khi đổi schema.

\- Phần nghiệp vụ cốt lõi (gửi tin, đồng bộ sau nối lại, fan-out, outbox) do tôi viết tay; Claude viết test, boilerplate, review.

\- Không thêm tính năng ngoài phase hiện tại.

\- Thư mục ..\\secure-shop là dự án cũ của tôi, chỉ để tham khảo cấu hình JWT, OAuth2, Tailwind, Vite. Đọc lấy ý, không sao chép nguyên file.



\## Cấu trúc thư mục

ghost/

&#x20; backend/src/main/java/vn/ghost/

&#x20;   identity/ workspace/ channel/ messaging/ file/ notification/ moderation/ shared/

&#x20;   src/main/resources/db/migration/   V1 ... V9

&#x20; frontend/src/

&#x20;   features/   auth, workspace, channel, chat, thread, search, files, notification, admin

&#x20;   shared/     ws client, api client, ui, hooks

&#x20; docker-compose.yml   .github/workflows/ci.yml   k6/



\## Lệnh

\- Chạy: `docker compose up -d` rồi `./mvnw spring-boot:run`

\- Test: `./mvnw verify`

\- Frontend: `npm run dev`, `npm run lint`, `npm run test`

