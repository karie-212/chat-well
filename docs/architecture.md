# Kiến trúc Hệ thống và Kỹ thuật (Technical Architecture) - Chat-Well

> Tài liệu này giải thích kiến trúc tổng thể, cách tổ chức code, lý do chọn từng công nghệ (PostgreSQL, Redis, MinIO, STOMP), cơ chế đảm bảo độ tin cậy và khả năng mở rộng đa node của **Chat-Well**.

---

## 1. Sơ đồ kiến trúc tổng thể

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        Web["React 19 + Vite + Tailwind<br/>(REST + STOMP WS + Service Worker)"]
        Ext["Hệ thống bên ngoài<br/>(Webhook Client)"]
    end

    LB["Load Balancer / Reverse Proxy<br/>(HTTP + WebSocket Upgrade)"]

    subgraph Backend["Backend Cluster (Stateless Spring Boot 3.5 / Java 21)"]
        App1["Chat-Well Instance #1<br/>REST · STOMP · Workers"]
        App2["Chat-Well Instance #2<br/>REST · STOMP · Workers"]
    end

    subgraph Data["Hạ tầng Dữ liệu"]
        PG[("PostgreSQL 16<br/>27 bảng · Flyway · GIN/unaccent<br/>Row Locks · SKIP LOCKED")]
        RD[("Redis 7<br/>Pub/Sub Fan-out<br/>Presence/Typing TTL · Rate Limit")]
        S3[("MinIO (S3)<br/>Files · Ảnh bài viết · Avatar<br/>Presigned PUT/GET")]
    end

    Push["Web Push Service<br/>(Browser Push Gateway)"]
    OAuth["OAuth2 Providers<br/>(Google / GitHub)"]

    Web -->|"HTTPS / WSS"| LB
    Ext -->|"HTTPS Webhook"| LB
    Web -.->|"Upload/Download trực tiếp"| S3
    Web -.->|"OAuth2 Redirect"| OAuth

    LB --> App1
    LB --> App2

    App1 <--> PG
    App2 <--> PG
    App1 <-->|"Pub/Sub + TTL + Rate Limit"| RD
    App2 <-->|"Pub/Sub + TTL + Rate Limit"| RD
    App1 -->|"Presign & Verify SHA-256"| S3
    App2 -->|"Presign & Verify SHA-256"| S3
    App1 -->|"Outbox Worker"| Push
    App2 -->|"Outbox Worker"| Push
    App1 -.->|"Exchange Auth Code"| OAuth
```

---

## 2. Kiến trúc Backend: Modular Monolith

Thay vì tách sớm thành microservices (tốn chi phí mạng, transaction phân tán và vận hành), Chat-Well áp dụng **Modular Monolith** trong một ứng dụng Spring Boot duy nhất nhưng chia ranh giới nghiệp vụ rõ ràng:

```mermaid
flowchart LR
    identity["identity<br/>(User, JWT, Refresh, OAuth2)"]
    workspace["workspace<br/>(Workspace, Role, Invite)"]
    channel["channel<br/>(Channel, DM, ChannelAccessGuard)"]
    messaging["messaging<br/>(Message seq, STOMP, Thread, Search, Schedule)"]
    post["post<br/>(Posts, Comments, Likes, Search)"]
    file["file<br/>(MinIO Presign, SHA-256, Cleanup)"]
    notification["notification<br/>(Outbox Worker, Notifications, Web Push)"]
    moderation["moderation<br/>(Webhook BOT, Report, Block, Audit Log)"]
    shared["shared<br/>(DomainException, ProblemDetail Handler)"]

    workspace --> identity
    channel --> workspace
    messaging --> channel
    messaging --> file
    messaging --> notification
    post --> workspace
    post --> file
    post --> notification
    moderation --> channel
    moderation --> messaging
    identity --> shared
    workspace --> shared
    channel --> shared
    messaging --> shared
    post --> shared
```

### Quy ước thiết kế bên trong Backend
- **Tổ chức theo module nghiệp vụ:** Mỗi module nằm gọn trong `vn.chatwell.<module>` (để phẳng khi số lượng file gọn, tránh lồng thư mục rỗng thừa).
- **Không lạm dụng interface + Impl:** Chỉ tạo interface khi thực sự có nhiều hơn một cài đặt.
- **DTO là Java `record`:** Bất biến, gọn, rõ ràng hợp đồng dữ liệu.
- **Entity JPA thuần (không Lombok cho entity có quan hệ):** Tránh các lỗi kinh điển như `StackOverflowError` ở `toString`/`hashCode` hoặc lazy-loading ngoài ý muốn; `spring.jpa.open-in-view: false` ép mọi truy vấn kết thúc trong tầng service.
- **Giao tiếp xuyên module có kiểm soát:** Các module không tự viết SQL đụng sang bảng quyền của nhau; mọi kiểm tra quyền kênh đều đi qua `ChannelAccessGuard`.

---

## 3. Chiến lược Lưu trữ và Hạ tầng

### 3.1. PostgreSQL 16 - Nguồn sự thật duy nhất (Single Source of Truth)
PostgreSQL gánh toàn bộ các bất biến quan trọng bằng **ràng buộc cứng ở tầng DB** thay vì chỉ dựa vào `if/else` ở Java:
- **Flyway và `ddl-auto: validate`:** Mọi thay đổi schema đi qua migration `V1` đến `V12`; không bao giờ sửa migration đã chạy.
- **Partial Unique Indexes:**
  - `UNIQUE (slug) WHERE deleted_at IS NULL` (tái sử dụng slug workspace đã xóa mềm).
  - `UNIQUE (workspace_id, lower(name)) WHERE kind <> 'DM'` và `UNIQUE (workspace_id, dm_key) WHERE kind = 'DM'`.
  - `UNIQUE (user_id, message_id, kind) WHERE message_id IS NOT NULL` (chống trùng thông báo khi outbox retry).
- **Composite Foreign Keys (FK kép):**
  - `(workspace_id, channel_id)` và `(workspace_id, user_id)` trên `channel_members` ngăn chèn thành viên từ workspace khác vào kênh.
  - `(channel_id, parent_id)` trên `messages` ngăn trả lời thread chéo kênh.
  - `(channel_id, message_id)` trên `pins` ngăn ghim tin nhắn chéo kênh.
- **Row-level Concurrency Control:**
  - `UPDATE invites SET used_count = used_count + 1 WHERE ... AND used_count < max_uses` chống race condition lời mời.
  - `UPDATE channels SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq` gán thứ tự tin nhắn nguyên tử.
  - `SELECT ... FOR UPDATE SKIP LOCKED` cho Outbox worker và Scheduled message worker chạy đa node không xử lý trùng.
- **Full-Text Search tiếng Việt:** Extension `unaccent`, hàm `IMMUTABLE` bọc `unaccent`, cấu hình `simple` và chỉ mục `GIN` trên `search_vector` (cả `messages` và `posts`).
- **Append-only Audit Log:** Trigger PostgreSQL chặn tuyệt đối `UPDATE` và `DELETE` trên `audit_logs`.

### 3.2. Redis 7 - Tầng Tốc độ và Liên lạc Đa Node
Redis **không** giữ dữ liệu nguồn sự thật (mất Redis không làm mất lịch sử tin nhắn hay dữ liệu người dùng); Redis đảm nhiệm 3 việc:
1. **Pub/Sub Fan-out (Phase 5):** Khi Instance #1 lưu tin nhắn xong và commit DB, nó publish sự kiện lên kênh Redis Pub/Sub để cả Instance #1 và #2 đều nhận được và đẩy xuống các WebSocket client đang nối vào chính mình.
2. **Dữ liệu ngắn hạn theo TTL (Phase 6):** Trạng thái `typing` (TTL khoảng 4 giây) và `presence` online/offline (TTL khoảng 35 giây, gia hạn bằng heartbeat) để không làm quá tải ghi PostgreSQL.
3. **Rate Limiting (Phase 14):** Chặn spam đăng nhập, gửi tin, tạo bài viết, presign file theo IP/user bằng bộ đếm nguyên tử Redis.

### 3.3. MinIO (S3-Compatible) - Lưu trữ File Tách Biệt Luồng Ứng dụng
- Backend **không** nhận stream file 25 MB qua Spring MVC (tránh nghẽn RAM và thread pool).
- Thay vào đó dùng **Upload 2 bước (Presigned URL)**: Client xin URL có chữ ký sống ngắn, upload thẳng lên MinIO, sau đó báo backend xác minh kích thước và `SHA-256` trước khi chuyển trạng thái từ `PENDING` sang `READY`.

---

## 4. Kiến trúc Frontend (React 19 + TypeScript + Tailwind 4)

- **Feature-based folder structure:**
  - `src/features/` (`auth`, `workspace`, `channel`, `chat`, `thread`, `post`, `search`, `files`, `notification`, `admin`)
  - `src/shared/` (`api/httpClient.ts`, `api/queryClient.ts`, `ws/` STOMP client, `ui/`, `hooks/`)
- **Server State và Realtime State:**
  - **TanStack Query** quản lý cache và đồng bộ dữ liệu REST (workspaces, channels, members, posts, notifications).
  - **STOMP WebSocket client (`@stomp/stompjs`)** kết nối 1 socket duy nhất, tự động reconnect với exponential backoff, phát hiện khoảng trống `seq` (`gap detection`) và gọi API tải bù `afterSeq`, đồng thời cập nhật thẳng vào cache của TanStack Query.
- **Optimistic UI và Deduplication:** Khi gửi tin nhắn, client sinh sẵn `client_msg_id` (UUID) và hiển thị ngay tin tạm ("Đang gửi..."); khi sự kiện thật từ server quay về khớp `client_msg_id`, tin tạm được thay bằng tin chính thức có `seq`.
- **Auto-refresh an toàn (`httpClient.ts`):** Access token nằm trong RAM; khi nhiều API cùng nhận `401`, chúng dùng chung 1 `refreshPromise` duy nhất để gọi `/api/auth/refresh` một lần, tránh tự kích hoạt nhầm Reuse Detection ở backend.

---

## 5. Bảo mật (Security by Design)

| Mối đe dọa | Biện pháp phòng thủ trong Chat-Well |
|---|---|
| XSS đánh cắp token dài hạn | Access token chỉ giữ trong RAM (15 phút); Refresh token trong cookie `httpOnly`, `Path=/api/auth`. |
| Đánh cắp Refresh Token | Xoay vòng mỗi lần refresh; khi phát hiện dùng lại token cũ sẽ thu hồi ngay cả `family_id`. |
| Lộ dữ liệu DB | Mật khẩu băm `BCrypt`; Refresh token, Invite token, Webhook token chỉ lưu `SHA-256` hash. |
| IDOR / Truy cập chéo workspace | Mọi endpoint kiểm tra thành viên qua `workspace_members` / `ChannelAccessGuard` theo `jwt.sub`; DB ép thêm FK kép. |
| Chiếm quyền WebSocket | Xác thực JWT ở STOMP `CONNECT`; kiểm quyền kênh ở cả `SUBSCRIBE` và `SEND`. |
| Rò rỉ bí mật / dữ liệu nhạy cảm | Cấm log nội dung tin nhắn, mật khẩu, token; secret đọc từ biến môi trường; lỗi `500` ẩn stacktrace. |
| Phá hoại dấu vết kiểm toán | Trigger PostgreSQL chặn `UPDATE`/`DELETE` trên `audit_logs`. |

---

## 6. Khả năng mở rộng và Đánh đổi kỹ thuật (Trade-offs)

- **Điểm nghẽn chủ đích (`channels.last_seq`):** Gán `seq` bằng `UPDATE channels SET last_seq = last_seq + 1 RETURNING last_seq` dùng khóa dòng PostgreSQL để đảm bảo 100% không trùng, không hụt `seq`. Đánh đổi là trong một **kênh siêu nóng** (hàng trăm người gửi trong cùng 1 giây), các transaction sẽ xếp hàng chờ khóa dòng này. Ở **Phase 14**, dự án dùng **k6** đo chính xác độ trễ p95/p99 trước khi quyết định có cần tối ưu (ví dụ batching hoặc Redis sequence) hay không, đúng tinh thần *"đo trước khi tối ưu"*.
- **Chạy nhiều instance backend:** Không dùng state cục bộ trong RAM cho session, pub/sub hay lock; toàn bộ chia sẻ qua PostgreSQL và Redis nên có thể chạy 2+ node sau Load Balancer mà không cần sticky session cho REST.
