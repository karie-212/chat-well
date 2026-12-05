# Schema chốt (27 bảng, PostgreSQL 16)

Đây là nguồn sự thật của database. Khi code hay prompt mâu thuẫn với file này, file này thắng. Đổi schema đồng nghĩa với việc thêm migration Flyway mới và cập nhật file này.

## Quy ước chung
- Khóa chính `uuid` mặc định `gen_random_uuid()`; riêng `outbox_events` và `audit_logs` dùng `bigint GENERATED ALWAYS AS IDENTITY` để có thứ tự.
- Thời gian `timestamptz`, mặc định `now()`. Trạng thái và loại là `text` kèm `CHECK` có tên (ví dụ `ck_messages_seq_positive`).
- Không xóa cứng `users`, `workspaces`, `messages` (xóa mềm bằng `deleted_at`). Mọi FK tới chúng là `RESTRICT`.
- Bảng phụ thuộc thuần vào tin nhắn (`reactions`, `mentions`, `pins`, `bookmarks`, `message_files`) dùng `ON DELETE CASCADE` theo tin.
- Tìm kiếm dùng cấu hình `simple` + `unaccent` (tiếng Việt không có stemmer).

## Danh tính
**users**: id, email, password_hash (NULL khi BOT hoặc tài khoản chỉ đăng nhập OAuth2), display_name (1 đến 50 ký tự), avatar_file_id (NULL hoặc FK trỏ tới `files(id) ON DELETE SET NULL`, thêm ở V7), status (ACTIVE, LOCKED), system_role (USER, ADMIN, BOT), created_at, deleted_at.
- `UNIQUE (lower(email))`. Ban đầu ở V1 có `CHECK (system_role = 'BOT' OR password_hash IS NOT NULL)`; từ V11 (OAuth2) nới lỏng để user đăng nhập Google/GitHub có thể không đặt mật khẩu (ứng dụng đảm bảo user không phải BOT có mật khẩu hoặc ít nhất 1 bản ghi `oauth_accounts`).

**oauth_accounts** *(thêm ở V11)*: id, user_id (FK trỏ tới `users(id) ON DELETE RESTRICT`), provider (GOOGLE, GITHUB), provider_user_id, email, created_at.
- `UNIQUE (provider, provider_user_id)`, `UNIQUE (user_id, provider)`. Index `(user_id)`.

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
**channels**: id, workspace_id, kind (PUBLIC, PRIVATE, DM), name, dm_key, category (nullable, 1-50 ký tự, thêm ở V5), topic (nullable, <= 200 ký tự, thêm ở V5), slowmode_seconds (int mặc định 0, 0-21600 giây, thêm ở V5), last_seq, created_by, created_at, archived_at.
- `UNIQUE (workspace_id, id)` (làm đích cho FK kép).
- `UNIQUE (workspace_id, lower(name)) WHERE kind <> 'DM'`.
- `UNIQUE (workspace_id, dm_key) WHERE kind = 'DM'`. `dm_key` = hai user id sắp theo thứ tự nhỏ-lớn, nối bằng dấu `:`.
- `CHECK ((kind = 'DM') = (name IS NULL))`, `CHECK ((kind = 'DM') = (dm_key IS NOT NULL))`, `CHECK (last_seq >= 0)`.
- `CHECK (kind <> 'DM' OR (category IS NULL AND topic IS NULL AND slowmode_seconds = 0))`.

**channel_members**: PK (channel_id, user_id), workspace_id, last_read_seq, muted, notification_level (`ALL`, `MENTIONS_ONLY`, `NONE`, mặc định `ALL`, thêm ở V5 - đồng bộ với `muted`), joined_at.
- FK `(workspace_id, channel_id)` trỏ tới `channels (workspace_id, id)`; FK `(workspace_id, user_id)` trỏ tới `workspace_members (workspace_id, user_id)`.
- `CHECK (last_read_seq >= 0)`. Index `(user_id)` cho "kênh của tôi".

## Tin nhắn
**messages**: id, channel_id, seq, sender_id, body, parent_id, client_msg_id, edited_at, deleted_at, created_at, search_vector.
- `UNIQUE (channel_id, id)`, `UNIQUE (channel_id, seq)`, `UNIQUE (channel_id, sender_id, client_msg_id)`.
- FK `(channel_id, parent_id)` trỏ tới `messages (channel_id, id)`: tin trả lời luôn cùng kênh. Tin trả lời vẫn nhận `seq` của kênh như tin thường.
- `CHECK (seq >= 1)`, `CHECK (length(body) <= 4000)`, `CHECK (parent_id IS NULL OR parent_id <> id)`.
- Index GIN `(search_vector)`; index `(parent_id) WHERE parent_id IS NOT NULL`.
- Trigger cập nhật `search_vector`; khi `deleted_at` được đặt thì `body = ''` và `search_vector = NULL`, `seq` giữ nguyên.

**reactions**: id, message_id, user_id, emoji (1 đến 32 ký tự), created_at.
- `UNIQUE (message_id, user_id, emoji)` (cũng phục vụ truy vấn theo `message_id`).

**mentions**: id, message_id, mentioned_user_id.
- `UNIQUE (message_id, mentioned_user_id)`. Index `(mentioned_user_id, message_id)`.

**pins**: id, channel_id, message_id, pinned_by, created_at.
- `UNIQUE (channel_id, message_id)`. FK `(channel_id, message_id)` trỏ tới `messages (channel_id, id)`.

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
**notifications**: id, user_id, kind (MENTION, REPLY, DM, INVITE, POST_COMMENT, POST_LIKE), message_id (nullable khi thông báo từ bài viết), post_id (nullable, thêm ở V12), read_at, created_at.
- Partial unique index `(user_id, message_id, kind) WHERE message_id IS NOT NULL` và `(user_id, post_id, kind) WHERE post_id IS NOT NULL` để job outbox chạy lại không tạo trùng.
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

## Đăng bài và Bảng tin cộng đồng *(thêm ở V12)*
**posts**: id, workspace_id (FK trỏ tới `workspaces(id) ON DELETE RESTRICT`), channel_id (nullable, FK kép `(workspace_id, channel_id)` trỏ tới `channels(workspace_id, id)` nếu gắn vào kênh cụ thể), author_id (FK trỏ tới `users(id) ON DELETE RESTRICT`), title (1 đến 200 ký tự), body (1 đến 20000 ký tự, Markdown), pinned (boolean mặc định false), status (PUBLISHED, ARCHIVED), created_at, updated_at, deleted_at, search_vector.
- Index `(workspace_id, pinned DESC, created_at DESC) WHERE deleted_at IS NULL`; index GIN `(search_vector)`.
- Trigger cập nhật `search_vector` từ `title` + `body` bằng `simple` + `unaccent`; khi `deleted_at` được đặt thì xóa `search_vector = NULL`.

**post_files**: PK (post_id, file_id). FK post `ON DELETE CASCADE`, FK file `ON DELETE RESTRICT`.

**post_comments**: id, post_id (FK trỏ tới `posts(id) ON DELETE CASCADE`), author_id (FK trỏ tới `users(id) ON DELETE RESTRICT`), parent_id (nullable, FK `(post_id, parent_id)` trỏ tới `post_comments(post_id, id)` để đảm bảo reply cùng bài viết), body (1 đến 4000 ký tự), created_at, updated_at, deleted_at.
- `UNIQUE (post_id, id)`. `CHECK (parent_id IS NULL OR parent_id <> id)`. Index `(post_id, created_at ASC)`.

**post_likes**: PK (post_id, user_id), created_at. FK post `ON DELETE CASCADE`, FK user `ON DELETE RESTRICT`. Index `(post_id)`.

## Gán seq cho tin nhắn
Trong một transaction: `UPDATE channels SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq`, rồi `INSERT` tin với `seq` đó. Khóa dòng của `channels` tuần tự hóa người gửi trong cùng kênh, nên không bao giờ trùng hoặc hụt `seq`. Đánh đổi: kênh rất đông người gửi sẽ tranh nhau khóa này (đo ở phase cuối).

## Do ứng dụng giữ, DB không ép
- Người gửi phải là thành viên kênh lúc gửi (thành viên có thể rời kênh nhưng lịch sử vẫn còn).
- `workspaces.owner_id` phải có role OWNER trong `workspace_members`.
- Đánh dấu đã đọc: `last_read_seq = LEAST(GREATEST(last_read_seq, :seq), channel.last_seq)`.
- Mention chỉ tạo cho thành viên của kênh.
