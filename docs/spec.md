# Đặc tả Sản phẩm và Chức năng (Product & API Spec) - Chat-Well

> Tài liệu này mô tả đầy đủ phạm vi sản phẩm, ma trận phân quyền, quy tắc nghiệp vụ, hợp đồng API (REST + STOMP WebSocket) và yêu cầu phi chức năng của **Chat-Well**.
> Nguồn sự thật về database nằm tại [docs/schema.md](schema.md).

---

## 1. Tầm nhìn sản phẩm

**Chat-Well** là nền tảng **Chat Realtime và Cộng đồng Đa Workspace** (kết hợp mô hình Slack/Discord Chat + Bảng tin/Forum cộng đồng):
- Mỗi tổ chức / đội nhóm / cộng đồng vận hành trong một **Workspace** độc lập.
- Bên trong mỗi Workspace có 2 không gian chính:
  1. **Kênh chat realtime (`Channels` và `DM`):** Trao đổi tức thời theo thứ tự chuẩn xác, không mất tin khi rớt mạng, hỗ trợ Thread, Reaction, Mention, File, Hẹn giờ gửi, Webhook Bot.
  2. **Bảng tin / Forum (`Posts`):** Đăng bài viết dài dạng Markdown kèm ảnh/tệp, thảo luận bằng bình luận phân cấp, ghim thông báo quan trọng, thích bài viết và tìm kiếm toàn văn tiếng Việt.

---

## 2. Vai trò và Ma trận phân quyền

### 2.1. Vai trò toàn hệ thống (`users.system_role`)
| Vai trò | Mô tả |
|---|---|
| `USER` | Người dùng thông thường (đăng ký bằng Email/Mật khẩu hoặc Google/GitHub OAuth2). |
| `ADMIN` | Quản trị viên nền tảng (xử lý report toàn hệ thống, khóa tài khoản vi phạm). |
| `BOT` | Tài khoản kỹ thuật gắn với Webhook (không có mật khẩu, chỉ gửi tin qua Webhook token). |

### 2.2. Ma trận quyền trong Workspace (`workspace_members.role`)
| Hành động | `OWNER` | `ADMIN` | `MEMBER` | Người ngoài |
|---|:---:|:---:|:---:|:---:|
| Xem thông tin workspace và danh sách thành viên | Có | Có | Có | Không (`403`) |
| Tạo / thu hồi lời mời (`ADMIN` / `MEMBER`) | Có | Có | Không (`403`) | Không (`403`) |
| Đổi vai trò thành viên (`ADMIN` và `MEMBER`) | Có | Không (`403`) | Không (`403`) | Không (`403`) |
| Xóa mềm workspace | Có | Không (`403`) | Không (`403`) | Không (`403`) |
| Tạo kênh `PUBLIC` / `PRIVATE` hoặc mở `DM` | Có | Có | Có | Không (`403`) |
| Tham gia kênh `PUBLIC` | Có | Có | Có | Không (`403`) |
| Archive kênh / quản lý Webhook / xem Audit Log | Có | Có | Không (`403`) | Không (`403`) |
| Đăng bài viết và bình luận trên Bảng tin workspace | Có | Có | Có | Không (`403`) |
| Ghim / ẩn / xóa bài viết của người khác | Có | Có | Không (`403`) | Không (`403`) |

> **Nguyên tắc bắt buộc:** Mọi kiểm tra quyền thực hiện ở backend theo `jwt.sub` và bảng thành viên (`workspace_members`, `channel_members`), không bao giờ tin dữ liệu role/workspaceId do client tự khai báo.

---

## 3. Đặc tả chức năng theo Module

### 3.1. Danh tính và Xác thực (`identity` - Phase 1, 8, 12)
- **Email và Mật khẩu:** Đăng ký (chuẩn hóa email chữ thường, `UNIQUE (lower(email))`, mật khẩu 8-72 ký tự băm bằng BCrypt), đăng nhập, đăng xuất.
- **Phiên làm việc (Session):**
  - Access Token: JWT HS256 sống ngắn (15 phút), gửi qua header `Authorization: Bearer <token>`, lưu trong RAM ở client (không lưu `localStorage`).
  - Refresh Token: Chuỗi ngẫu nhiên 256-bit lưu trong cookie `httpOnly`, `SameSite=Lax`, `Path=/api/auth`; DB chỉ lưu `SHA-256(token)`.
  - **Rotation và Reuse Detection:** Mỗi lần refresh cấp token mới cùng `family_id`, đánh dấu `used_at` token cũ. Nếu token đã có `used_at` bị gửi lại, hệ thống thu hồi toàn bộ `family_id` và trả `401 REFRESH_TOKEN_REUSED`.
- **Social Login (`Phase 12`):** Đăng nhập bằng **Google / GitHub** qua OAuth2 Authorization Code + `state`/PKCE. Nếu email đã tồn tại và đã xác minh từ provider thì liên kết vào bảng `oauth_accounts`; sau khi callback thành công phát đúng cặp JWT và Refresh Cookie như đăng nhập thường.
- **Hồ sơ và Avatar (`Phase 8`):** Cập nhật `display_name` (1-50 ký tự) và `avatar_file_id` (chỉ nhận file trạng thái `READY` thuộc chính user).

### 3.2. Workspace và Lời mời (`workspace` - Phase 2)
- Tạo workspace (`name` 1-80 ký tự, `slug` `^[a-z0-9]+(?:-[a-z0-9]+)*$` 2-50 ký tự). Partial unique index cho phép tái sử dụng `slug` sau khi workspace cũ xóa mềm.
- Người tạo tự động trở thành `OWNER` trong cùng transaction.
- Lời mời chỉ cấp quyền `ADMIN` hoặc `MEMBER` (cấm `OWNER` ở cả DB và code), có `max_uses > 0` và `expires_at`, chỉ lưu `SHA-256(token)`.
- Chấp nhận lời mời tăng `used_count` bằng `UPDATE` nguyên tử có điều kiện để chặn vượt quá `max_uses` khi nhiều người bấm cùng lúc. User đã là thành viên không bị trừ lượt dùng.

### 3.3. Kênh chat (`channel` - Phase 3)
- 3 loại kênh: `PUBLIC` (ai trong workspace cũng thấy và tham gia được), `PRIVATE` (chỉ vào khi được mời), `DM` (nhắn 1-1 giữa 2 thành viên cùng workspace).
- `dm_key = min(userA, userB) + ":" + max(userA, userB)` đảm bảo A mở DM với B và B mở DM với A luôn trả về đúng 1 kênh duy nhất.
- FK kép `(workspace_id, channel_id)` và `(workspace_id, user_id)` ở `channel_members` chặn triệt để việc thêm thành viên chéo workspace ở tầng PostgreSQL.
- `ChannelAccessGuard` là điểm kiểm tra quyền duy nhất cho REST, WebSocket, File và Search.

### 3.4. Nhắn tin Realtime và Đồng bộ (`messaging` - Phase 4, 5, 6)
- **Thứ tự tuyệt đối theo `seq`:** Khi gửi tin, trong 1 transaction tăng `channels.last_seq = last_seq + 1 RETURNING last_seq` rồi chèn `messages` với `seq` đó. Không bao giờ sắp xếp bằng `created_at`.
- **Idempotency:** Mọi yêu cầu gửi tin bắt buộc gửi kèm `client_msg_id` (UUID do client sinh). Ràng buộc `UNIQUE (channel_id, sender_id, client_msg_id)` đảm bảo retry khi mạng chập chờn không tạo tin trùng.
- **Phát Realtime an toàn:** STOMP `SEND` gọi cùng service với REST. Sự kiện realtime chỉ được đẩy lên Redis Pub/Sub sau khi DB commit (`@TransactionalEventListener(AFTER_COMMIT)`), sau đó mọi instance backend fan-out xuống subscriber STOMP.
- **Đồng bộ sau rớt mạng (Gap Detection):** Client theo dõi `lastSeq` của kênh. Khi nhận sự kiện mới có `seq > lastSeq + 1` hoặc vừa reconnect WebSocket, client gọi `GET /api/channels/{id}/messages?afterSeq={lastSeq}` để tải bù và khử trùng theo `seq`.
- **Trạng thái đọc và Unread:** Đánh dấu đã đọc chỉ tiến lên và không vượt quá `channel.last_seq`:
  `last_read_seq = LEAST(GREATEST(last_read_seq, :seq), channel.last_seq)`.
- **Typing và Online Presence:** Lưu tạm trên Redis với TTL ngắn (Typing ~4s, Presence heartbeat ~35s), không ghi PostgreSQL.

### 3.5. Thread, Tương tác và Hẹn giờ (`messaging` - Phase 7, 10)
- **Thread:** Tin trả lời có `parent_id` kèm FK kép `(channel_id, parent_id)` đảm bảo cùng kênh và vẫn nhận `seq` của kênh.
- **Reaction / Pin / Bookmark:** Reaction toggle theo `(message_id, user_id, emoji)`; Pin theo kênh; Bookmark theo cá nhân. Xóa tin nhắn sẽ cascade xóa các bảng phụ thuộc thuần.
- **Mention:** Tự động trích xuất `@mention`, chỉ tạo bản ghi `mentions` cho thành viên đang thuộc kênh.
- **Tin hẹn giờ (`scheduled_messages`):** Job định kỳ quét tin `PENDING` đến hạn và gửi qua service nhắn tin với `client_msg_id = scheduled_messages.id` để chạy lại không gửi trùng.

### 3.6. Quản lý File (`file` - Phase 8)
- Upload 2 bước qua MinIO:
  1. `POST /api/files/presign` tạo bản ghi `PENDING` (giới hạn `<= 25 MB`), trả Presigned PUT URL.
  2. Client upload thẳng lên MinIO, sau đó gọi `POST /api/files/{id}/complete` để backend xác minh kích thước và `SHA-256` trên MinIO rồi chuyển sang `READY`.
- Chỉ file `READY` mới được gắn vào tin nhắn, bài viết hoặc avatar. Job định kỳ dọn các file `PENDING` quá hạn (mồ côi).

### 3.7. Thông báo và Web Push (`notification` - Phase 9)
- Sự kiện cần thông báo (`MENTION`, `REPLY`, `DM`, `INVITE`, `POST_COMMENT`, `POST_LIKE`) được ghi vào `outbox_events` **trong cùng transaction** với nghiệp vụ chính.
- Worker nền dùng `SELECT ... FOR UPDATE SKIP LOCKED` đọc theo thứ tự `id`, tạo `notifications` idempotent (nhờ partial unique index) và gửi Web Push tới `push_subscriptions` của user.

### 3.8. Tìm kiếm toàn văn (`search` - Phase 10, 13)
- Dùng PostgreSQL `tsvector` + GIN index với cấu hình `simple` + hàm `IMMUTABLE` bọc `unaccent` (tìm `"thong bao"` khớp `"Thông báo"`).
- Luôn lọc theo danh sách kênh/workspace mà user có quyền truy cập và loại trừ user bị block.

### 3.9. Tích hợp và Kiểm duyệt (`moderation` - Phase 11)
- **Webhook Bot:** Mỗi webhook gắn với 1 user `BOT` và lưu `token_hash`. Hệ thống ngoài POST vào webhook endpoint để bắn tin vào kênh qua đúng pipeline `seq` và realtime.
- **Report và Block:** Thành viên báo cáo tin nhắn (`UNIQUE (message_id, reporter_id)`), Admin xử lý (`RESOLVED` / `DISMISSED`). User có thể chặn nhau (`user_blocks`).
- **Audit Logs:** Bảng `audit_logs` (`bigint identity`) có trigger PostgreSQL **chặn tuyệt đối `UPDATE` và `DELETE`** (append-only).

### 3.10. Nền tảng Đăng bài / Bảng tin (`post` - Phase 13)
- Thành viên workspace có thể đăng bài viết (`title` 1-200 ký tự, `body` Markdown tối đa 20.000 ký tự), tùy chọn gắn vào một kênh hoặc toàn workspace, đính kèm ảnh/tệp `READY` từ MinIO (`post_files`).
- Bình luận (`post_comments`) hỗ trợ trả lời lồng (`parent_id` cùng bài viết), xóa mềm.
- Tương tác: Thích/Bỏ thích (`post_likes`), Ghim bài quan trọng (`pinned` bởi `OWNER`/`ADMIN`), Tìm kiếm toàn văn tiếng Việt trên `title` và `body`.
- Khi có bình luận hoặc lượt thích mới, hệ thống ghi sự kiện vào `outbox_events` để phát thông báo cho tác giả bài viết.

---

## 4. Hợp đồng API và WebSocket (Tổng quan)

### 4.1. Chuẩn lỗi thống nhất (`RFC 7807 ProblemDetail`)
Mọi lỗi `4xx` / `5xx` trả về `Content-Type: application/problem+json`:
```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "detail": "Slug workspace đã tồn tại",
  "code": "WORKSPACE_SLUG_TAKEN"
}
```
Lỗi validation `400` đính kèm thêm map `"errors": { "<field>": "<message>" }`. Lỗi `500` không bao giờ trả stacktrace hoặc message nội bộ.

### 4.2. Các nhóm REST Endpoint chính
| Nhóm | Endpoint tiêu biểu | Phase |
|---|---|---|
| Auth | `POST /api/auth/{register,login,refresh,logout}`, `GET /api/auth/me` | 1 |
| Social Auth | `GET /oauth2/authorization/{google,github}`, `GET /api/auth/oauth/accounts` | 12 |
| Workspace | `POST/GET /api/workspaces`, `DELETE /api/workspaces/{id}`, `GET/PATCH /api/workspaces/{id}/members`, `POST/GET/DELETE /api/workspaces/{id}/invites`, `POST /api/invites/{token}/accept` | 2 |
| Channel | `POST/GET /api/workspaces/{id}/channels`, `POST /api/workspaces/{id}/dm`, `POST /api/channels/{id}/join`, `POST /api/channels/{id}/members`, `DELETE /api/channels/{id}/members/me`, `POST /api/channels/{id}/archive` | 3 |
| Messaging | `POST/GET /api/channels/{id}/messages`, `PATCH/DELETE /api/messages/{id}`, `POST /api/channels/{id}/read` | 4, 6 |
| Thread và Interact | `GET /api/messages/{id}/replies`, `PUT/DELETE /api/messages/{id}/reactions/{emoji}`, `POST/DELETE /api/channels/{id}/pins/{msgId}`, `PUT/DELETE /api/bookmarks/{msgId}` | 7 |
| File và Profile | `POST /api/files/presign`, `POST /api/files/{id}/complete`, `GET /api/files/{id}/download-url`, `PATCH /api/users/me` | 8 |
| Notification | `GET /api/notifications`, `POST /api/notifications/{id}/read`, `POST/DELETE /api/push/subscriptions` | 9 |
| Search và Schedule | `GET /api/workspaces/{id}/search?q=...`, `POST/GET/DELETE /api/channels/{id}/scheduled-messages` | 10 |
| Moderation | `POST/DELETE /api/channels/{id}/webhooks`, `POST /api/webhooks/{token}`, `POST/GET/PATCH /api/reports`, `POST/DELETE /api/blocks/{userId}`, `GET /api/workspaces/{id}/audit-logs` | 11 |
| Posts / Forum | `POST/GET /api/workspaces/{id}/posts`, `GET/PATCH/DELETE /api/posts/{id}`, `POST /api/posts/{id}/pin`, `PUT/DELETE /api/posts/{id}/like`, `POST/GET /api/posts/{id}/comments`, `DELETE /api/comments/{id}` | 13 |

### 4.3. STOMP WebSocket Destinations (Phase 5 và 6)
- **Endpoint bắt tay:** `/ws` (gửi `Authorization: Bearer <accessToken>` trong header frame STOMP `CONNECT`).
- **Client gửi lên server (`SEND`):**
  - `/app/channels/{channelId}/messages` - gửi tin (gọi chung logic với REST, kiểm quyền ở `SEND`).
  - `/app/channels/{channelId}/typing` - báo đang nhập (TTL Redis).
  - `/app/presence/heartbeat` - gia hạn trạng thái online trên Redis.
- **Client đăng ký nhận (`SUBSCRIBE`, kiểm quyền ở `SUBSCRIBE`):**
  - `/topic/channels/{channelId}` - nhận tin mới, sửa/xóa tin, reaction, pin.
  - `/topic/channels/{channelId}/typing` - nhận sự kiện đang nhập.
  - `/topic/workspaces/{workspaceId}/presence` - cập nhật trạng thái online/offline.
  - `/user/queue/notifications` - nhận thông báo cá nhân realtime.

---

## 5. Yêu cầu phi chức năng (NFR)

- **Tính nhất quán dữ liệu:** Không bao giờ trùng/hụt `seq` trong cùng kênh (được kiểm chứng bằng test 50 luồng gửi đồng thời); không vượt quá `max_uses` của invite (đã kiểm chứng bằng test 10 luồng đồng thời).
- **Bảo mật:** Không log nội dung tin nhắn, mật khẩu, JWT hay refresh/invite/webhook token; mọi secret đọc từ biến môi trường; không lưu token dài hạn ở `localStorage`.
- **Khả năng mở rộng ngang:** Backend hoàn toàn stateless; chạy được 2+ instance sau load balancer nhờ Redis Pub/Sub (STOMP fan-out) và `FOR UPDATE SKIP LOCKED` (Outbox và Scheduled Jobs).
- **Khả năng kiểm thử:** Mọi quy tắc nghiệp vụ và ràng buộc DB đều có test tự động chạy bằng Testcontainers (PostgreSQL 16 + Redis 7 thật) trên CI.
