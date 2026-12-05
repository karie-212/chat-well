# Phase 3 - Kênh chat (Composite FK, Partial Unique Index & ChannelAccessGuard)

## 1. Kiến trúc FK kép và Điểm kiểm tra quyền dùng chung

```mermaid
flowchart TB
    WS["workspaces (id)"] --> WM["workspace_members<br/>PK (workspace_id, user_id)"]
    WS --> CH["channels<br/>UNIQUE (workspace_id, id)<br/>UNIQUE (workspace_id, lower(name)) WHERE kind <> 'DM'<br/>UNIQUE (workspace_id, dm_key) WHERE kind = 'DM'"]
    CH -->|"FK kép (workspace_id, channel_id)"| CM["channel_members<br/>PK (channel_id, user_id)<br/>workspace_id, last_read_seq, muted"]
    WM -->|"FK kép (workspace_id, user_id)"| CM

    subgraph Callers["Mọi luồng truy cập kênh"]
        REST["REST API (Messages / Files / Search)"]
        STOMP["STOMP SUBSCRIBE / SEND"]
        MOD["Moderation / Pins"]
    end

    REST --> Guard["ChannelAccessGuard<br/>requireCanAccess / requireCanSend"]
    STOMP --> Guard
    MOD --> Guard
    Guard --> CM
```

## 2. Giải thích các quyết định kỹ thuật

### Khóa ngoại kép (Composite Foreign Key) trên `channel_members`
- **Quyết định:** Lưu kèm `workspace_id` trong `channel_members` và đặt 2 khóa ngoại kép:
  1. `(workspace_id, channel_id)` trỏ tới `channels (workspace_id, id)`
  2. `(workspace_id, user_id)` trỏ tới `workspace_members (workspace_id, user_id)`
- **Vì sao chọn cách này:** Nếu chỉ đặt FK đơn `channel_id` tới `channels(id)` và `user_id` tới `users(id)`, một bug ở code ứng dụng có thể vô tình thêm user thuộc Workspace B vào kênh của Workspace A mà DB không hay biết. Với FK kép, cả `channel` và `user` bắt buộc phải cùng `workspace_id` ngay tại tầng PostgreSQL.

### Partial Unique Index cho tên kênh và `dm_key`
- **Quyết định:**
  - `UNIQUE (workspace_id, lower(name)) WHERE kind <> 'DM'`
  - `UNIQUE (workspace_id, dm_key) WHERE kind = 'DM'`
  - `dm_key = min(userA, userB) + ":" + max(userA, userB)`
- **Lý do:** Kênh `DM` có `name IS NULL`, còn `PUBLIC`/`PRIVATE` có `dm_key IS NULL`. Hai partial unique index và hai ràng buộc `CHECK ((kind = 'DM') = (name IS NULL))`, `CHECK ((kind = 'DM') = (dm_key IS NOT NULL))` đảm bảo mỗi loại kênh có cấu trúc hợp lệ tuyệt đối và mỗi cặp user trong cùng workspace chỉ tồn tại đúng 1 kênh DM duy nhất dù cả hai mở DM cùng lúc.

### Một chỗ kiểm tra quyền dùng chung (`ChannelAccessGuard`)
- **Quyết định:** Gom logic kiểm tra quyền vào `ChannelAccessGuard` (`requireCanAccess` cho đọc/subscribe, `requireCanSend` chặn thêm kênh đã `archived_at`).
- **Cách khác tệ ở đâu:** Nếu mỗi controller/service (Messaging REST, STOMP SUBSCRIBE, STOMP SEND, File, Search) tự viết lại query kiểm tra quyền, rất dễ quên một điều kiện (như quên kiểm tra workspace đã xóa mềm hoặc kênh đã archive), dẫn tới lỗ hổng phân quyền.

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| FK kép `(workspace_id, channel_id)` và `(workspace_id, user_id)` | Thêm user không thuộc workspace vào kênh của workspace khác |
| `UNIQUE (workspace_id, lower(name)) WHERE kind <> 'DM'` | Tạo 2 kênh trùng tên khác hoa/thường (`General` và `general`) trong cùng workspace |
| `UNIQUE (workspace_id, dm_key) WHERE kind = 'DM'` + sắp `min:max` | A nhắn B và B nhắn A tạo ra 2 phòng DM tách biệt |
| `CHECK ((kind = 'DM') = (name IS NULL))` và `(dm_key IS NOT NULL)` | Dữ liệu lai tạp (kênh PUBLIC có `dm_key` hoặc kênh DM có `name`) |
| `ChannelAccessGuard.requireCanSend` kiểm tra `archived_at` | Gửi tin hoặc mời thành viên mới vào kênh đã bị lưu trữ |
| Chặn `join` kênh `PRIVATE` và chặn `leave` kênh `DM` | Tự ý chui vào kênh riêng tư hoặc rời khỏi phòng DM làm gãy trải nghiệm 1-1 |

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao bảng `channels` cần thêm `UNIQUE (workspace_id, id)` trong khi `id` đã là `PRIMARY KEY`?
2. Hai FK kép trên `channel_members` ngăn chặn loại dữ liệu sai cụ thể nào?
3. Tại sao `dm_key` phải sắp xếp 2 `user_id` theo thứ tự nhỏ-lớn thay vì lưu `senderId:targetId`?
4. Điều gì xảy ra nếu Alice và Bob bấm "Nhắn tin" cho nhau vào đúng cùng một mili-giây? Code xử lý race condition đó ra sao?
5. Tại sao `ChannelService.listVisibleChannels` gom tất cả `peerId` của các kênh `DM` để gọi `userRepository.findAllById(...)` một lần thay vì gọi `findById` trong vòng lặp?
6. Sự khác nhau giữa `ChannelAccessGuard.requireCanAccess` và `ChannelAccessGuard.requireCanSend` là gì?
7. Vì sao `uq_channels_workspace_name` phải có mệnh đề `WHERE kind <> 'DM'`?
8. Trong bảng `channel_members`, cột `last_read_seq` và index `(user_id)` phục vụ cho những truy vấn nào ở các phase tiếp theo?

---

## Đáp án

1. Trong PostgreSQL, đích của một `FOREIGN KEY (workspace_id, channel_id)` bắt buộc phải có ràng buộc `PRIMARY KEY` hoặc `UNIQUE` khớp đúng cặp cột `(workspace_id, id)`.
2. Ngăn không cho một user không thuộc workspace X (hoặc chỉ thuộc workspace Y) được chèn vào `channel_members` của một kênh thuộc workspace X.
3. Để cặp `(Alice, Bob)` và `(Bob, Alice)` sinh ra cùng một `dm_key` duy nhất, tránh tạo 2 phòng DM riêng biệt cho cùng 2 người.
4. Cả hai cùng thử `INSERT` cùng `dm_key`; PostgreSQL cho 1 transaction thành công và ném `DataIntegrityViolationException` ở transaction còn lại; `ChannelService.createDmChannel` bắt lỗi này và đọc lại kênh DM vừa tạo để cả 2 bên nhận cùng 1 `channelId`.
5. Để tránh bài toán **N+1 query** (nếu user có 50 phòng DM sẽ bắn 50 câu `SELECT` riêng lẻ tới bảng `users` thay vì 1 câu `WHERE id IN (...)`).
6. `requireCanAccess` cho phép đọc lịch sử/xem kênh kể cả khi kênh đã `archived_at`; `requireCanSend` kiểm tra thêm `archived_at IS NULL` để chặn gửi tin mới vào kênh đã lưu trữ.
7. Vì các kênh `DM` đều có `name IS NULL`; tách điều kiện `WHERE kind <> 'DM'` thể hiện rõ ràng ý định nghiệp vụ và giữ index chỉ đánh trên các kênh có tên.
8. `last_read_seq` dùng để tính số tin chưa đọc (`channels.last_seq - channel_members.last_read_seq`) ở Phase 6, còn index `(user_id)` tăng tốc truy vấn danh sách "kênh của tôi" khi user đăng nhập hoặc tìm kiếm toàn văn theo quyền kênh.
