# Chat-Well

Ứng dụng chat nhóm realtime đa workspace, được xây dựng theo kiến trúc **Modular Monolith** với trọng tâm vào độ tin cậy của dữ liệu (thứ tự tin nhắn, idempotency, chống race condition, và đồng bộ không mất tin khi rớt mạng).

## Công nghệ sử dụng

* **Backend:** Java 21, Spring Boot 3.5 (Web, Security, OAuth2 Resource Server, WebSocket STOMP, JPA), Flyway
* **Database & Infra:** PostgreSQL 16, Redis 7, MinIO (S3-compatible object storage)
* **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, React Router
* **Testing & CI:** JUnit 5, Testcontainers (PostgreSQL 16 + Redis 7 thật), Vitest, GitHub Actions, k6

## Các nguyên tắc kỹ thuật cốt lõi

* **Schema là nguồn sự thật ([docs/schema.md](docs/schema.md)):** 22 bảng PostgreSQL 16 quản lý hoàn toàn bằng Flyway (`ddl-auto=validate`), không xóa cứng `users`, `workspaces`, `messages`.
* **Xác thực an toàn:** JWT Access Token ngắn hạn giữ trong bộ nhớ client; Refresh Token lưu cookie `httpOnly` (`SameSite=Lax`), chỉ lưu `SHA-256` hash trong DB, xoay vòng theo `family_id` và tự động thu hồi cả family khi phát hiện dùng lại.
* **Chống Race Condition ở tầng DB:** Lời mời tăng `used_count` bằng `UPDATE ... WHERE used_count < max_uses`; tin nhắn gán `seq` tăng nguyên tử theo kênh thay vì dựa vào đồng hồ.
* **Idempotency & Realtime an toàn:** Gửi tin idempotent theo `client_msg_id`; chỉ phát sự kiện STOMP/Redis Pub/Sub sau khi transaction commit; thông báo & Web Push đi qua Transactional Outbox (`FOR UPDATE SKIP LOCKED`).
* **Chuẩn lỗi thống nhất:** Toàn bộ lỗi REST và Security trả về định dạng RFC 7807 `ProblemDetail` (`application/problem+json`), không lộ stacktrace hay thông tin nội bộ.

## Cấu trúc thư mục

```text
chat-well/
├── backend/
│   ├── src/main/java/vn/chatwell/
│   │   ├── identity/       # Đăng ký, đăng nhập, JWT, xoay refresh token
│   │   ├── workspace/      # Workspace, phân quyền OWNER/ADMIN/MEMBER, lời mời nguyên tử
│   │   ├── channel/        # Kênh PUBLIC/PRIVATE/DM, kiểm tra quyền dùng chung
│   │   ├── messaging/      # Gửi tin theo seq, STOMP realtime, thread, tìm kiếm
│   │   ├── file/           # Presigned URL MinIO, xác minh SHA-256
│   │   ├── notification/   # Transactional outbox, thông báo, Web Push
│   │   ├── moderation/     # Webhook BOT, report, block, audit log append-only
│   │   └── shared/         # DomainException, GlobalExceptionHandler (ProblemDetail)
│   └── src/main/resources/db/migration/   # Flyway migrations (V1 .. V9)
├── frontend/
│   └── src/
│       ├── features/       # UI chia theo nghiệp vụ (auth, workspace, channel, chat, ...)
│       └── shared/         # httpClient (auto-refresh), queryClient, ws client
├── docs/
│   ├── schema.md           # Thiết kế 22 bảng PostgreSQL 16
│   ├── roadmap.md          # Lộ trình phát triển 13 phase
│   └── learn/              # Ghi chú kiến trúc & câu hỏi tự kiểm tra sau mỗi phase
├── k6/                     # Kịch bản đo tải
└── docker-compose.yml      # PostgreSQL 16, Redis 7, MinIO
```

## Chạy dự án ở máy local

### Yêu cầu
* Java 21+
* Node.js 22+
* Docker Desktop

### 1. Tạo file biến môi trường và bật hạ tầng
```bash
cp .env.example .env
docker compose up -d
```

### 2. Chạy Backend
```bash
# Windows
cd backend
.\mvnw.cmd spring-boot:run

# macOS / Linux
cd backend
./mvnw spring-boot:run
```

### 3. Chạy Frontend
```bash
cd frontend
npm ci
npm run dev
```
Truy cập `http://localhost:5173` (Vite tự động proxy `/api` và `/ws` sang `http://localhost:8080`).

## Chạy kiểm thử

```bash
# Backend (tự động khởi tạo PostgreSQL 16 + Redis 7 bằng Testcontainers)
cd backend
.\mvnw.cmd verify   # hoặc ./mvnw verify

# Frontend
cd frontend
npm run lint
npm run test
npm run build
```

## Tiến độ lộ trình ([docs/roadmap.md](docs/roadmap.md))

| Phase | Nội dung | Trạng thái | Ghi chú học |
|---|---|---|---|
| 0 | Nền móng, `ProblemDetail`, Testcontainers, CI | Hoàn thành | [phase-0.md](docs/learn/phase-0.md) |
| 1 | Danh tính (`V1`, JWT, xoay refresh token theo `family_id`) | Hoàn thành | [phase-1.md](docs/learn/phase-1.md) |
| 2 | Workspace (`V2`, phân quyền, lời mời nguyên tử) | Hoàn thành | [phase-2.md](docs/learn/phase-2.md) |
| 3 | Kênh chat (`V3`, `PUBLIC`/`PRIVATE`/`DM`, `ChannelAccessGuard`) | Tiếp theo | — |
| 4–6 | Gửi tin theo `seq`, Realtime STOMP + Redis Pub/Sub, đồng bộ sau nối lại | Chưa làm | — |
| 7–12 | Thread, File MinIO, Outbox & Web Push, Search, Moderation, Load test k6 | Chưa làm | — |
