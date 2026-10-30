# Schema chốt (22 bảng, PostgreSQL 16)

Đây là nguồn sự thật của database. Khi code hay prompt mâu thuẫn với file này, file này thắng. Đổi schema = thêm migration Flyway mới và cập nhật file này.

## Quy ước chung
- Khóa chính `uuid` mặc định `gen_random_uuid()`; riêng `outbox_events` và `audit_logs` dùng `bigint GENERATED ALWAYS AS IDENTITY` để có thứ tự.
- Thời gian `timestamptz`, mặc định `now()`. Trạng thái và loại là `text` kèm `CHECK` có tên (ví dụ `ck_messages_seq_positive`).
- Không xóa cứng `users`, `workspaces`, `messages` (xóa mềm bằng `deleted_at`). Mọi FK tới chúng là `RESTRICT`.
- Bảng phụ thuộc thuần vào tin nhắn (`reactions`, `mentions`, `pins`, `bookmarks`, `message_files`) dùng `ON DELETE CASCADE` theo tin.
- Tìm kiếm dùng cấu hình `simple` + `unaccent` (tiếng Việt không có stemmer).

## Danh tính
**users**: id, email, password_hash (NULL chỉ khi BOT), display_name (1 đến 50 ký tự), status (ACTIVE, LOCKED), system_role (USER, ADMIN, BOT), created_at, deleted_at.
- `UNIQUE (lower(email))`. `CHECK (system_role = 'BOT' OR password_hash IS NOT NULL)`.

**refresh_tokens**: id, user_id, token_hash UNIQUE, family_id, expires_at, used_at (đã xoay), revoked_at (bị thu hồi), created_at.
- Index `(user_id)`, `(family_id)`. Token có `used_at` mà bị dùng lại thì thu hồi cả `family_id`.

## Workspace
**workspaces**: id, slug, name, owner_id, created_at, deleted_at.
- `UNIQUE (slug) WHERE deleted_at IS NULL`.

**workspace_members**: PK (workspace_id, user_id), role (OWNER, ADMIN, MEMBER), joined_at.
- Index `(user_id)`.

**invites**: id, workspace_id, created_by, role (ADMIN, MEMBER; không cấp OWNER), token_hash UNIQUE, expires_at, max_uses, used_count, created_at, revoked_at.
- `CHECK (max_uses > 0)`, `CHECK (used_count >= 0 AND used_count <= max_uses)`. Tăng lượt dùng bằng `UPDATE ... SET used_count = used_count + 1 WHERE used_count < max_uses AND expires_at > now() AND revoked_at IS NULL`.

## Kênh
**channels**: id, workspace_id, kind (PUBLIC, PRIVATE, DM), name, dm_key, last_seq, created_by, created_at, archived_at.
- `UNIQUE (workspace_id, id)` (làm đích cho FK kép).
- `UNIQUE (workspace_id, lower(name)) WHERE kind <> 'DM'`.
- `UNIQUE (workspace_id, dm_key) WHERE kind = 'DM'`. `dm_key` = hai user id sắp theo thứ tự nhỏ-lớn, nối bằng dấu `:`.
- `CHECK ((kind = 'DM') = (name IS NULL))`, `CHECK ((kind = 'DM') = (dm_key IS NOT NULL))`, `CHECK (last_seq >= 0)`.

**channel_members**: PK (channel_id, user_id), workspace_id, last_read_seq, muted, joined_at.
- FK `(workspace_id, channel_id)` → `channels (workspace_id, id)`; FK `(workspace_id, user_id)` → `workspace_members (workspace_id, user_id)`.
- `CHECK (last_read_seq >= 0)`. Index `(user_id)` cho "kênh của tôi".

## Tin nhắn
**messages**: id, channel_id, seq, sender_id, body, parent_id, client_msg_id, edited_at, deleted_at, created_at, search_vector.
- `UNIQUE (channel_id, id)`, `UNIQUE (channel_id, seq)`, `UNIQUE (channel_id, sender_id, client_msg_id)`.
- FK `(channel_id, parent_id)` → `messages (channel_id, id)`: tin trả lời luôn cùng kênh. Tin trả lời vẫn nhận `seq` của kênh như tin thường.
- `CHECK (seq >= 1)`, `CHECK (length(body) <= 4000)`, `CHECK (parent_id IS NULL OR parent_id <> id)`.
- Index GIN `(search_vector)`; index `(parent_id) WHERE parent_id IS NOT NULL`.
- Trigger cập nhật `search_vector`; khi `deleted_at` được đặt thì `body = ''` và `search_vector = NULL`, `seq` giữ nguyên.

**reactions**: id, message_id, user_id, emoji (1 đến 32 ký tự), created_at.
- `UNIQUE (message_id, user_id, emoji)` (cũng phục vụ truy vấn theo `message_id`).

**mentions**: id, message_id, mentioned_user_id.
- `UNIQUE (message_id, mentioned_user_id)`. Index `(mentioned_user_id, message_id)`.

**pins**: id, channel_id, message_id, pinned_by, created_at.
- `UNIQUE (channel_id, message_id)`. FK `(channel_id, message_id)` → `messages (channel_id, id)`.

**bookmarks**: PK (user_id, message_id), created_at.

**scheduled_messages**: id, channel_id, sender_id, body (1 đến 4000), send_at, status (PENDING, SENT, CANCELLED), message_id, created_at.
- `CHECK ((status = 'SENT') = (message_id IS NOT NULL))`.
- Partial index `(send_at) WHERE status = 'PENDING'`. Khi gửi, dùng chính `id` làm `client_msg_id` để job chạy lại không gửi trùng.

## File
**files**: id, uploader_id, storage_key UNIQUE, size_bytes, mime_type, sha256, status (PENDING, READY), created_at.
- `CHECK (size_bytes > 0 AND size_bytes <= 26214400)` (25 MB), `CHECK ((status = 'READY') = (sha256 IS NOT NULL))`.
- Index `(status, created_at)` cho job dọn file mồ côi.

**message_files**: PK (message_id, file_id). FK message `CASCADE`, FK file `RESTRICT`.

## Thông báo
**notifications**: id, user_id, kind (MENTION, REPLY, DM, INVITE), message_id, read_at, created_at.
- `UNIQUE (user_id, message_id, kind)` để job outbox chạy lại không tạo trùng.
- Index `(user_id, created_at DESC)`; partial index `(user_id, created_at DESC) WHERE read_at IS NULL`.

**push_subscriptions**: id, user_id, endpoint UNIQUE, p256dh, auth, created_at.

**outbox_events**: id (bigint identity), aggregate_id, type, payload jsonb, created_at, processed_at, attempts (mặc định 0).
- Partial index `(id) WHERE processed_at IS NULL`. Job đọc bằng `FOR UPDATE SKIP LOCKED`, xử lý theo thứ tự `id`.

## Tích hợp và kiểm duyệt
**webhooks**: id, channel_id, bot_user_id, token_hash UNIQUE, created_by, created_at, revoked_at.
- Mỗi webhook có một user `BOT`; tin gửi từ webhook dùng `bot_user_id` làm `sender_id`.

**reports**: id, message_id, reporter_id, reason (1 đến 500 ký tự), status (OPEN, RESOLVED, DISMISSED), created_at, resolved_by, resolved_at.
- `UNIQUE (message_id, reporter_id)`.

**user_blocks**: PK (blocker_id, blocked_id), created_at.
- `CHECK (blocker_id <> blocked_id)`. Index `(blocked_id)`.

**audit_logs**: id (bigint identity), workspace_id, actor_id, action, target_type, target_id, metadata jsonb, created_at.
- Trigger chặn `UPDATE` và `DELETE`. Index `(workspace_id, created_at DESC)`.

## Gán seq cho tin nhắn
Trong một transaction: `UPDATE channels SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq`, rồi `INSERT` tin với `seq` đó. Khóa dòng của `channels` tuần tự hóa người gửi trong cùng kênh, nên không bao giờ trùng hoặc hụt `seq`. Đánh đổi: kênh rất đông người gửi sẽ tranh nhau khóa này (đo ở phase cuối).

## Do ứng dụng giữ, DB không ép
- Người gửi phải là thành viên kênh lúc gửi (thành viên có thể rời kênh nhưng lịch sử vẫn còn).
- `workspaces.owner_id` phải có role OWNER trong `workspace_members`.
- Đánh dấu đã đọc: `last_read_seq = LEAST(GREATEST(last_read_seq, :seq), channel.last_seq)`.
- Mention chỉ tạo cho thành viên của kênh.
