# Lộ trình Chat-Well

15 phase, mỗi phase một phiên. Phase sau chỉ dựa vào phase trước; hết mỗi phase app chạy được. Backend trước, frontend của phase đó ngay sau, để luôn nhìn thấy kết quả.

## Nhịp làm mỗi phase
1. Trình bày kế hoạch chi tiết (file, thứ tự, vì sao), chờ duyệt.
2. Migration và test ràng buộc DB (chèn sai phải bị chặn).
3. Test quy tắc nghiệp vụ trước (đỏ).
4. Code cho xanh. Phần cốt lõi do tác giả viết tay, Claude review.
5. Frontend của phase.
6. `docs/learn/phase-N.md`.

## Quy ước Git
- Mỗi phase một nhánh (ví dụ `feat/identity`), merge vào `main` khi CI xanh; `main` luôn xanh.
- Commit nhỏ, mỗi commit là một bước chạy được. Ví dụ phase Danh tính:
  ```
  feat: migration bảng users và refresh_tokens
  test: ràng buộc email không phân biệt hoa thường
  feat: đăng ký và đăng nhập
  test: xoay refresh token và thu hồi cả family khi dùng lại
  feat: xoay refresh token
  feat: trang đăng nhập và đăng ký
  docs: ghi chú học phần danh tính
  ```
- Commit test trước code được phép trên nhánh, để thấy rõ nhịp test trước.

## Phân bổ migration
| Migration | Nội dung |
|---|---|
| V1 | extension `unaccent`, `users`, `refresh_tokens` |
| V2 | `workspaces`, `workspace_members`, `invites` |
| V3 | `channels`, `channel_members` |
| V4 | `messages` + trigger `search_vector` |
| V5 | mở rộng `channels` (`category`, `topic`, `slowmode_seconds`) và `channel_members.notification_level` |
| V6 | `reactions`, `mentions`, `pins`, `bookmarks` |
| V7 | `files`, `message_files`, cột `users.avatar_file_id` |
| V8 | `outbox_events`, `notifications`, `push_subscriptions` |
| V9 | `scheduled_messages` |
| V10 | `webhooks`, `reports`, `user_blocks`, `audit_logs` + trigger chặn sửa/xóa |
| V11 | `oauth_accounts` + điều chỉnh ràng buộc `users.password_hash` cho Social Login |
| V12 | `posts`, `post_files`, `post_comments`, `post_likes` + trigger `search_vector` + mở rộng `notifications` |

## Các phase

| # | Phase | Nội dung chính | Khái niệm học | Viết tay |
|---|---|---|---|---|
| 0 | Nền móng | Chạy thử `./mvnw verify`, CI xanh, ghim tag MinIO, `mvnw.cmd`, chuẩn lỗi API (ProblemDetail) | Testcontainers, `@ServiceConnection`, Flyway | - |
| 1 | Danh tính | V1. Đăng ký, đăng nhập, Spring Security, JWT access ngắn hạn, refresh token trong cookie httpOnly xoay vòng theo `family_id`. Trang login/register | Băm mật khẩu, JWT, xoay refresh token và phát hiện dùng lại | Xoay và thu hồi family (tùy chọn) |
| 2 | Workspace | V2. Tạo workspace, slug, vai trò, lời mời tăng `used_count` nguyên tử. UI chuyển workspace | Phân quyền theo tài nguyên, race condition, UPDATE có điều kiện | - |
| 3 | Kênh | V3. PUBLIC/PRIVATE/DM, `dm_key`, tham gia/rời, "kênh của tôi". Một chỗ kiểm tra quyền dùng chung | FK kép, partial unique index | - |
| 4 | Gửi tin (REST) | V4. Gán `seq`, idempotent theo `client_msg_id`, lịch sử phân trang theo `seq`, sửa, xóa mềm | Row lock, isolation, idempotency key, keyset pagination | **Gửi tin**; test 50 luồng gửi đồng thời không trùng, không hụt `seq` |
| 5 | Realtime | STOMP, xác thực ở CONNECT, kiểm quyền SUBSCRIBE/SEND, phát sau commit, fan-out qua Redis pub/sub, client ws, optimistic UI | STOMP frame, `@TransactionalEventListener(AFTER_COMMIT)`, pub/sub | **Fan-out** |
| 6 | Đồng bộ, trạng thái đọc và Presence | Phát hiện hụt `seq` sau nối lại và tải bù, `last_read_seq`, số chưa đọc, typing và Online/Offline Presence (Redis TTL, không lưu DB) | At-least-once, khử trùng phía client, `LEAST/GREATEST`, Redis heartbeat | **Đồng bộ sau nối lại** |
| 7 | Thread và tương tác | V6. Trả lời thread, reaction, mention (chỉ thành viên kênh), pin, bookmark. UI thread | FK cùng kênh, CASCADE và RESTRICT | - |
| 8 | File và Avatar | V7. Presigned URL lên MinIO, chuyển trạng thái PENDING sang READY sau xác minh sha256, job dọn file mồ côi, cập nhật hồ sơ và avatar | Presigned URL, upload hai bước | - |
| 9 | Outbox và thông báo | V8. Ghi outbox cùng transaction, worker `SKIP LOCKED`, thông báo idempotent, Web Push | Transactional outbox, `FOR UPDATE SKIP LOCKED`, retry | **Outbox** |
| 10 | Tìm kiếm và hẹn giờ | Tìm toàn văn tiếng Việt (`simple` + `unaccent`) lọc theo quyền. V9 tin hẹn giờ dùng `id` làm `client_msg_id` | tsvector/GIN, hàm IMMUTABLE bọc `unaccent`, job chạy lại an toàn | - |
| 11 | Kiểm duyệt và tích hợp | V10. Webhook với user BOT, report, chặn người dùng, audit log append-only. Trang admin | Append-only bằng trigger, chỉ lưu hash của token | - |
| 12 | Đăng nhập xã hội (OAuth2) | V11. Login Google / GitHub bằng OAuth2 Authorization Code, liên kết tài khoản vào `oauth_accounts`, phát JWT + Refresh Cookie cùng chuẩn hiện có | OAuth2 Authorization Code, `state`/PKCE, account linking | - |
| 13 | Nền tảng đăng bài (Posts / Forum) | V12. Bảng tin cộng đồng theo workspace: đăng bài Markdown + đính kèm ảnh MinIO, bình luận phân cấp, like, ghim bài, tìm kiếm tiếng Việt và thông báo qua Outbox | Keyset pagination bài viết, tìm kiếm kết hợp `title` + `body`, dùng lại Outbox và MinIO | - |
| 14 | Đo tải và hoàn thiện | k6 đo tranh khóa `seq`, rate limit, metric/log (không log nội dung), Dockerfile, 2 instance sau load balancer | Đo trước khi tối ưu, Micrometer, rate limit bằng Redis | - |

Mốc: hết phase 6 là app chat realtime dùng được (đăng nhập, kênh, realtime, online/offline, không mất tin khi rớt mạng). Phase 7 đến 13 mở rộng thành nền tảng cộng tác đầy đủ (Thread, File/Avatar, Outbox/Push, Search, Moderation, Google OAuth2, Bảng tin Đăng bài). Phase 14 tối ưu và đóng gói production.

## Thư viện thêm theo phase
- Phase 1: Spring Security, JWT (`spring-boot-starter-oauth2-resource-server`), React Router.
- Phase 5: `@stomp/stompjs`.
- Phase 8: MinIO SDK.
- Phase 9: `web-push`.
- Phase 12: `spring-boot-starter-oauth2-client`.

## Quyết định mặc định
- Gửi tin qua REST trước (phase 4), STOMP SEND gọi cùng logic ở phase 5: nghiệp vụ không phụ thuộc kênh truyền.
- Access token trong header `Authorization`, refresh token trong cookie httpOnly; WebSocket gửi token trong header STOMP CONNECT.
- Mỗi phase một nhánh, merge khi CI xanh.
