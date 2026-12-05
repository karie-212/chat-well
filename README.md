# Chat-Well

![Java](https://img.shields.io/badge/Java-ED8B00?style=flat&logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring_Boot-6DB33F?style=flat&logo=springboot&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat&logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat&logo=docker&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?style=flat&logo=redis&logoColor=white)
![Architecture](https://img.shields.io/badge/Architecture-Modular_Monolith-2F66D0?style=flat)

Nền tảng **Chat nhóm Realtime và Cộng đồng Đăng bài đa Workspace**, được xây dựng theo kiến trúc **Modular Monolith** với trọng tâm vào độ tin cậy của dữ liệu (thứ tự tin nhắn theo `seq`, idempotency, chống race condition, đồng bộ không mất tin khi rớt mạng và tìm kiếm toàn văn tiếng Việt).

## Tính năng chính

- **Danh tính và bảo mật phiên:** Đăng ký, đăng nhập Email/Mật khẩu, JWT Access Token ngắn hạn trong bộ nhớ client, Refresh Token lưu cookie `httpOnly` xoay vòng theo `family_id` và thu hồi cả family khi phát hiện dùng lại.
- **Đa Workspace và phân quyền:** Quản lý nhiều workspace độc lập với vai trò `OWNER`, `ADMIN`, `MEMBER`; lời mời tham gia có giới hạn lượt dùng cập nhật nguyên tử chống race condition.
- **Kênh chat và DM:** Kênh `PUBLIC`, `PRIVATE` và nhắn tin trực tiếp `DM` 1-1; phân nhóm theo danh mục (`category`), mô tả kênh (`topic`), chế độ chậm (`slowmode`), cài đặt mức thông báo và chuyển kênh nhanh (`Ctrl+K`).
- **Nhắn tin realtime và đồng bộ:** WebSocket STOMP kết hợp Redis Pub/Sub fan-out đa instance, Optimistic UI theo `client_msg_id`, tự động phát hiện hụt `seq` và tải bù sau khi nối lại mạng, trạng thái đọc (`last_read_seq`), bộ đếm chưa đọc, chỉ báo đang nhập và trạng thái Online/Idle/DND/Custom Status trên Redis TTL.
- **Thread và tương tác:** Trả lời theo thread cùng kênh, thả biểu cảm emoji idempotent cập nhật realtime, `@mention` lọc theo thành viên kênh, ghim tin nhắn, lưu bookmark cá nhân, hỗ trợ Markdown và xem trước liên kết.

## Công nghệ sử dụng

- **Backend:** Java 21, Spring Boot 3.5 (Web, Security, OAuth2 Resource Server, WebSocket STOMP, JPA), Flyway
- **Database và Hạ tầng:** PostgreSQL 16, Redis 7, Object Storage tương thích S3 (MinIO)
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, React Router, Lucide Icons
- **Kiểm thử và CI:** JUnit 5, Testcontainers (PostgreSQL 16 và Redis 7 thật), Vitest, GitHub Actions, k6

## Nguyên tắc kỹ thuật cốt lõi

- **Quản lý schema chặt chẽ:** Cơ sở dữ liệu PostgreSQL 16 được quản lý hoàn toàn bằng Flyway kết hợp `ddl-auto=validate`; áp dụng xóa mềm (`deleted_at`) cho người dùng, workspace và tin nhắn.
- **Xác thực an toàn:** Access Token sống ngắn giữ trong RAM; Refresh Token lưu cookie `httpOnly` (`SameSite=Lax`, `Path=/api/auth`), chỉ lưu mã băm `SHA-256` trong DB và xoay vòng theo `family_id`.
- **Chống Race Condition ở tầng DB:** Lời mời tăng `used_count` bằng `UPDATE ... WHERE used_count < max_uses`; tin nhắn gán `seq` tăng nguyên tử theo kênh thay vì dựa vào đồng hồ hệ thống; reaction, pin và bookmark dùng `INSERT ... ON CONFLICT DO NOTHING`.
- **Idempotency và Realtime an toàn:** Gửi tin idempotent theo `client_msg_id`; chỉ phát sự kiện STOMP/Redis Pub/Sub sau khi transaction commit (`@TransactionalEventListener(AFTER_COMMIT)`).
- **Chuẩn lỗi thống nhất:** Toàn bộ lỗi REST và Security trả về định dạng RFC 7807 `ProblemDetail` (`application/problem+json`), không lộ stacktrace hay thông tin nội bộ.

## Cấu trúc thư mục

```text
chat-well/
├── backend/
│   ├── src/main/java/vn/chatwell/
│   │   ├── identity/       # Đăng ký, đăng nhập, JWT, xoay refresh token
│   │   ├── workspace/      # Workspace, phân quyền OWNER/ADMIN/MEMBER, lời mời nguyên tử, presence
│   │   ├── channel/        # Kênh PUBLIC/PRIVATE/DM, cài đặt kênh, ChannelAccessGuard
│   │   ├── messaging/      # Gửi tin theo seq, STOMP realtime, thread, reaction, mention, pin, bookmark
│   │   └── shared/         # DomainException, GlobalExceptionHandler (ProblemDetail), cấu hình WebSocket
│   └── src/main/resources/db/migration/   # Flyway SQL migrations
├── frontend/
│   └── src/
│       ├── features/       # Giao diện chia theo nghiệp vụ (auth, workspace, channel, chat, thread)
│       └── shared/         # httpClient (auto-refresh), queryClient, STOMP client, UI primitives
├── k6/                     # Kịch bản đo tải
└── docker-compose.yml      # PostgreSQL 16, Redis 7, MinIO
```

## Chạy dự án ở máy local

### Yêu cầu
- Java 21+
- Node.js 22+
- Docker Desktop

### 1. Tạo file biến môi trường và bật hạ tầng
```bash
cp .env.example .env
docker compose up -d postgres redis
```

### 2. Chạy Backend
```bash
# Windows (PowerShell)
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
Truy cập địa chỉ Vite hiển thị (mặc định `http://localhost:5173`). Vite tự động proxy `/api` và `/ws` sang backend (`http://localhost:8080`, có thể đổi bằng biến môi trường `VITE_API_TARGET`).

## Chạy kiểm thử

```bash
# Backend (tự động khởi tạo PostgreSQL 16 và Redis 7 bằng Testcontainers)
cd backend
.\mvnw.cmd verify   # hoặc ./mvnw verify

# Frontend
cd frontend
npm run lint
npm run test
npm run build
```
