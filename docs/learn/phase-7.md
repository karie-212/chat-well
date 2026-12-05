# Phase 7 - Thread và Tương tác (Reactions, Mentions, Pins, Bookmarks)

## 1. Luồng kiến trúc tổng quan

```mermaid
sequenceDiagram
    actor User as Client (ChatPane / ThreadDrawer)
    participant API as MessageController / InteractionController
    participant Guard as ChannelAccessGuard
    participant Svc as MessageService / InteractionService
    participant DB as PostgreSQL 16 (V6)
    participant Pub as RealtimeEventPublisher (AFTER_COMMIT)
    participant Redis as Redis Pub/Sub

    User->>API: POST /channels/{id}/messages (parentId + @mention)
    API->>Guard: requireCanSend(userId, channelId)
    Guard-->>Svc: Channel hợp lệ, chưa archive
    Svc->>DB: Kiểm tra parent cùng kênh, chưa xóa, không lồng cấp 2
    Svc->>DB: Lock channel, tăng seq, INSERT messages
    Svc->>DB: MentionSyncService lọc @handle theo channel_members rồi INSERT mentions
    Svc->>DB: Commit transaction
    DB-->>Pub: TransactionPhase.AFTER_COMMIT
    Pub->>Redis: Publish MessageEvent(CREATED)
    Redis-->>User: STOMP /topic/channels/{id} cập nhật timeline và replyCount

    User->>API: PUT /messages/{id}/reactions/{emoji}
    API->>Guard: requireCanSend(userId, channelId)
    Svc->>DB: INSERT reactions ... ON CONFLICT DO NOTHING
    Svc->>DB: Commit transaction
    DB-->>Pub: AFTER_COMMIT
    Pub->>Redis: Publish MessageEvent(REACTIONS_UPDATED, bookmarked=false)
    Redis-->>User: Cập nhật reaction pills realtime (giữ nguyên bookmarked cục bộ)
```

---

## 2. Các quyết định kỹ thuật trọng tâm

### 2.1. Tin trả lời Thread vẫn nhận `seq` của kênh
- Trong `messages`, `parent_id` có khóa ngoại kép `FOREIGN KEY (channel_id, parent_id) REFERENCES messages (channel_id, id) ON DELETE RESTRICT`, ép tin trả lời **luôn nằm cùng kênh** với tin gốc.
- Tin trả lời vẫn đi qua đúng pipeline khóa dòng kênh, tăng `channels.last_seq` và gán `seq` liên tục. Nhờ vậy cơ chế **phát hiện hụt `seq` (`seq > lastSeq + 1`)** và **tải bù `afterSeq`** ở Phase 6 không bao giờ bị hổng chuỗi số.
- Trên giao diện, tin trả lời vừa hiển thị gọn trong timeline với dòng ngữ cảnh `Trả lời <tác giả>`, vừa mở được **Thread Drawer** chuyên biệt bên phải (`GET /api/messages/{id}/replies`), đồng thời tin gốc hiển thị nút `"N trả lời"` cập nhật realtime.
- Giới hạn **1 cấp thread** (chặn reply vào một reply bằng `400 NESTED_THREAD_NOT_ALLOWED`) để tránh cây phân cấp sâu khó đọc và giữ UX thống nhất kiểu Slack/Discord.

### 2.2. FK kép cùng kênh và phân biệt `CASCADE` với `RESTRICT`
- **`pins`** dùng khóa ngoại kép `FOREIGN KEY (channel_id, message_id) REFERENCES messages (channel_id, id) ON DELETE CASCADE`: PostgreSQL chặn triệt để việc ghim tin nhắn của kênh A sang kênh B ngay cả khi tầng ứng dụng có bug.
- **Bảng phụ thuộc thuần vào tin nhắn** (`reactions`, `mentions`, `pins`, `bookmarks`) dùng `ON DELETE CASCADE` theo `messages(id)`: nếu dọn/xóa cứng tin nhắn, dữ liệu phụ thuộc tự sạch theo.
- **Tham chiếu tới `users(id)` và `channels(id)`** luôn dùng `ON DELETE RESTRICT`: không bao giờ vô tình xóa cứng user/kênh làm mất dấu lịch sử.
- Khi **xóa mềm** tin nhắn (`deleted_at = now()`), ứng dụng chủ động dọn `mentions` và `pins` của tin đó để tin đã xóa không tồn tại trong danh sách Tin đã ghim hay Nhắc đến bạn.

### 2.3. Idempotency an toàn trước race condition bằng `ON CONFLICT DO NOTHING`
- Khi người dùng bấm đúp nút Reaction, Ghim hoặc Bookmark, 2 request có thể chạm DB cùng millisecond.
- Thay vì `if (!exists()) save()` (dễ gặp `DataIntegrityViolationException` làm rollback cả transaction PostgreSQL), repository dùng truy vấn nguyên tử:
  `INSERT INTO ... ON CONFLICT (...) DO NOTHING` trả về số dòng ảnh hưởng (`1` nếu mới tạo, `0` nếu đã tồn tại).
- Với thao tác xóa, dùng `@Modifying(flushAutomatically = true) @Query("DELETE FROM ...")` trả về `int` trực tiếp trong **1 câu SQL**, tránh bẫy `deleteBy...` sinh `SELECT` + `DELETE` (và tránh `ClassCastException` / `null` unbox sang `long` ở Spring Data JPA).

### 2.4. Chống truy vấn N+1 bằng `MessageEnricher` theo lô (batch)
- Mỗi trang lịch sử 50 tin nhắn cần kèm tên người gửi, số lượng trả lời (`replyCount`), danh sách `reactions`, `mentionedUserIds`, trạng thái `pinned` và `bookmarked`.
- Nếu truy vấn từng tin nhắn sẽ phát sinh tới `1 + 50 * 6 = 301` câu SQL.
- `MessageEnricher` gom tất cả `messageIds` của trang rồi chạy **đúng 6 câu truy vấn theo lô** (`WHERE message_id IN (:ids)` và `GROUP BY parent_id`), giảm số round-trip về hằng số `O(1)` theo số trang.

### 2.5. Bảo mật dữ liệu riêng tư trong Broadcast và Mention
- **`bookmarked` là trạng thái riêng tư của từng user:** Khi phát sự kiện `MessageEvent` lên `/topic/channels/{channelId}` cho cả kênh, server dùng `enrichForBroadcast()` với `bookmarked = false`. Ở frontend, hàm `mergeBySeq(..., preserveBookmarked = true)` giữ nguyên cờ `bookmarked` hiện có của người dùng trên trình duyệt.
- **Mention chỉ lưu cho thành viên kênh:** `MentionSyncService` loại bỏ nội dung trong code block (```` ``` ```` và `` `...` ``) trước khi bắt `@handle`, đồng thời lọc chặt danh sách thành viên hiện tại từ `channel_members`. Kể cả khi client gửi chèn `mentionedUserIds` chứa người ngoài kênh, backend đều bỏ qua.
- **Bookmark và Mention luôn kiểm tra quyền đọc hiện tại:** Nếu Bob từng bookmark một tin ở kênh A rồi sau đó rời kênh A, `GET /api/bookmarks` và `GET /api/mentions` tự động lọc bỏ tin ở kênh A để không rò rỉ dữ liệu cũ.

---

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc thiết kế | Lỗi thực tế được chặn |
|---|---|
| `UNIQUE (message_id, user_id, emoji)` + `ON CONFLICT DO NOTHING` | Click đúp hoặc 2 tab thả cùng 1 emoji cùng lúc làm đếm sai số reaction hoặc lỗi 500 transaction aborted |
| `CHECK (char_length(emoji) BETWEEN 1 AND 32 AND btrim(emoji) <> '')` | Chèn reaction rỗng, chỉ có dấu cách, hoặc chuỗi rác dài phá vỡ giao diện |
| FK kép `pins (channel_id, message_id)` trỏ tới `messages (channel_id, id)` | API lỗi hoặc kẻ tấn công truyền `channelB` + `msgOfChannelA` để ghim chéo kênh |
| Chặn `parent.parentId != null` và `parent.deletedAt != null` | Tạo cây thread lồng nhiều tầng không có UI hỗ trợ, hoặc trả lời vào tin nhắn đã bị xóa |
| `MentionSyncService` lọc theo `channel_members` và bỏ code span | Spam mention tới người ngoài kênh hoặc gõ `@Override` trong code block tạo mention giả |
| `enrichForBroadcast()` không gửi `bookmarked` của người gọi + client giữ cờ cục bộ | Tab của user B bị nhảy sáng nút Bookmark khi user A thả reaction hoặc ghim tin |
| `GET /api/bookmarks` và `/api/mentions` lọc theo `channel_members` hiện tại | Rò rỉ nội dung kênh private sau khi user đã rời kênh hoặc workspace bị xóa mềm |
| `MessageEnricher` batch `IN (:messageIds)` | Bùng nổ truy vấn N+1 làm chậm API lấy lịch sử tin nhắn khi tải 50-100 tin |

---

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao bảng `pins` cần khóa ngoại kép `(channel_id, message_id)` trỏ tới `messages (channel_id, id)` thay vì chỉ cần `message_id REFERENCES messages(id)`?
2. Vì sao `reactions`, `mentions`, `pins`, `bookmarks` dùng `ON DELETE CASCADE` với `messages(id)` nhưng lại dùng `ON DELETE RESTRICT` với `users(id)`?
3. Nếu không dùng `INSERT ... ON CONFLICT DO NOTHING` mà viết `if (!repo.exists(...)) repo.save(...)` trong `@Transactional`, điều gì xảy ra khi 2 request thả cùng một reaction tới đồng thời?
4. Tại sao khi lấy danh sách lịch sử kênh (`GET /api/channels/{id}/messages`), ta vẫn giữ tin trả lời thread nhận `seq` liên tục của kênh thay vì tách dãy `seq` riêng cho từng thread?
5. Trong `MentionSyncService`, vì sao khi sửa tin nhắn (`editMessage`) ta phải gọi `flush()` sau `deleteByMessageId` trước khi lưu danh sách mention mới?
6. Tại sao sự kiện `MessageEvent(REACTIONS_UPDATED)` phát qua `/topic/channels/{id}` luôn đặt `bookmarked = false`, và frontend xử lý thế nào để không làm mất trạng thái bookmark của người xem?
7. Điều gì xảy ra nếu một người dùng đã lưu bookmark một tin nhắn trong kênh Private rồi sau đó rời kênh đó?
8. Vì sao `MessageEnricher` giúp tránh bài toán N+1 khi tải 50 tin nhắn? Với 50 tin nhắn, số câu SQL bổ sung để lấy tên người gửi, reply count, reactions, mentions, pins, bookmarks là bao nhiêu?

---

## 5. Đáp án

1. Nếu chỉ dùng `message_id REFERENCES messages(id)`, DB không ngăn được việc chèn một dòng `pins` có `channel_id = B` nhưng `message_id` lại thuộc kênh `A`. Khóa ngoại kép ép PostgreSQL xác minh cặp `(channel_id, message_id)` tồn tại đúng cùng một dòng trong `messages`.
2. Bốn bảng này là dữ liệu phụ thuộc hoàn toàn vào tin nhắn nên nếu tin nhắn bị xóa cứng ở tầng DB thì chúng không còn ý nghĩa (`CASCADE`). Ngược lại, `users` không bao giờ được xóa cứng (chỉ xóa mềm qua `deleted_at`); `RESTRICT` đóng vai trò lưới an toàn ngăn thao tác `DELETE FROM users` làm hỏng tính toàn vẹn lịch sử.
3. Cả 2 luồng đều thấy `exists() == false`, cả 2 cùng `INSERT`, luồng thứ hai dính `UniqueConstraintViolation` khiến PostgreSQL đánh dấu toàn bộ transaction là `aborted` (không thể tiếp tục query trong cùng transaction và dễ trả lỗi 500). `ON CONFLICT DO NOTHING` xử lý nguyên tử ở tầng DB mà không làm hỏng transaction.
4. Cơ chế đồng bộ sau rớt mạng ở Phase 6 dựa vào tính liên tục của `seq` (khi `event.seq > lastSeq + 1` sẽ tải bù bằng `afterSeq`). Nếu ẩn hoặc tách `seq` của tin reply khỏi dãy `seq` kênh, client sẽ liên tục tưởng bị mất tin hoặc không thể tính `last_read_seq` / `unreadCount` thống nhất.
5. Hibernate thường trì hoãn câu `DELETE` hoặc sắp xếp thứ tự thực thi `INSERT` trước `DELETE` trong action queue lúc flush cuối transaction. Nếu người dùng giữ lại 1 `@mention` cũ khi sửa tin, `INSERT` chạy trước `DELETE` sẽ va vào ràng buộc `UNIQUE (message_id, mentioned_user_id)`. Gọi `flush()` (hoặc `@Modifying(flushAutomatically = true)`) đảm bảo `DELETE` chạy xuống DB trước.
6. Topic `/topic/channels/{id}` là kênh broadcast dùng chung cho mọi thành viên; nếu gắn `bookmarked` của người thực hiện thao tác, người xem khác sẽ nhận sai trạng thái (hoặc lộ việc người kia có bookmark hay không). Vì vậy broadcast luôn gửi `bookmarked = false`, còn frontend khi nhận sự kiện broadcast sẽ giữ nguyên giá trị `bookmarked` hiện có trong cache của từng client.
7. `GET /api/bookmarks` luôn đối chiếu lại bảng `channel_members` (và `workspaces.deleted_at IS NULL`) tại thời điểm truy vấn. Do người dùng không còn là thành viên kênh đó, tin nhắn bị lọc bỏ khỏi kết quả trả về, không bao giờ rò rỉ dữ liệu cũ.
8. Thay vì chạy 6 truy vấn cho mỗi tin nhắn (`50 * 6 = 300` truy vấn), `MessageEnricher` gom 50 `messageId` vào danh sách và chạy đúng **6 câu truy vấn theo lô** (`IN (:ids)` / `GROUP BY parent_id`), nên tổng số truy vấn là hằng số không tăng theo kích thước trang.
