# Phase 4 - Gửi tin nhắn qua REST (`seq` nguyên tử, Idempotency & Keyset Pagination)

## 1. Luồng gán `seq` nguyên tử và Chống gửi trùng (`client_msg_id`)

```mermaid
sequenceDiagram
    participant C as Client (50 luồng song song / retry)
    participant S as MessageService (@Transactional)
    participant DB as PostgreSQL (channels, messages)

    C->>S: POST /api/channels/{id}/messages { clientMsgId, body }
    S->>DB: ChannelAccessGuard.requireCanSend(senderId, channelId)
    S->>DB: Fast path: kiểm tra (channel_id, sender_id, client_msg_id)
    alt Đã tồn tại (retry)
        DB-->>S: Trả về tin nhắn cũ (không đụng channels.last_seq)
        S-->>C: 200 OK (đúng id và seq cũ)
    else Chưa tồn tại
        S->>DB: SELECT 1 FROM channels WHERE id = ? FOR UPDATE (khóa dòng kênh)
        S->>DB: Kiểm tra lại (channel_id, sender_id, client_msg_id) dưới khóa
        S->>DB: UPDATE channels SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq
        S->>DB: INSERT INTO messages (..., seq, client_msg_id)
        Note over DB: Trigger tự tính search_vector = to_tsvector('simple', immutable_unaccent(body))
        S->>DB: COMMIT (nhả khóa dòng kênh)
        S-->>C: 201 Created { id, seq, ... }
    end
```

## 2. Giải thích các quyết định kỹ thuật

### Gán thứ tự bằng `seq` nguyên tử theo kênh thay vì `created_at`
- **Quyết định:** Khóa dòng `channels` (`FOR UPDATE`), tăng `last_seq = last_seq + 1 RETURNING last_seq`, rồi chèn `messages` trong cùng 1 transaction.
- **Cách khác tệ ở đâu:** Nếu sắp xếp bằng `created_at` (thời gian hệ thống):
  1. Hai server backend có thể lệch đồng hồ vài mili-giây khiến tin nhắn hiển thị sai thứ tự giữa các người dùng.
  2. Hai tin nhắn đến cùng mili-giây không có thứ tự phân định.
  3. Client không thể biết mình có bị **hụt tin** sau khi rớt mạng hay không (với `seq`, hễ thấy `14` sau `10` là biết ngay thiếu `11, 12, 13`).

### Idempotency theo `(channel_id, sender_id, client_msg_id)` dưới khóa dòng
- **Quyết định:** Kiểm tra `client_msg_id` ở fast path trước khi khóa, rồi kiểm tra lại lần 2 sau khi giữ `FOR UPDATE` trên dòng kênh, kết hợp ràng buộc `UNIQUE (channel_id, sender_id, client_msg_id)` ở PostgreSQL.
- **Lý do:** Khi mạng chập chờn, client có thể retry gửi lại cùng một tin nhắn 2-3 lần. Việc kiểm tra lại dưới khóa đảm bảo không tăng oan `last_seq` (không gây hụt `seq`) và không gây lỗi `DataIntegrityViolationException` không cần thiết.

### Keyset Pagination (`beforeSeq` / `afterSeq`) thay vì `OFFSET`
- **Quyết định:** Phân trang dựa vào `seq < :beforeSeq` (tải tin cũ) và `seq > :afterSeq` (đồng bộ tin mới), lấy `limit + 1` dòng để xác định chính xác `hasMore`.
- **Cách khác tệ ở đâu:** `OFFSET 5000` buộc DB quét và bỏ qua 5000 dòng (chậm dần theo độ dài kênh) và bị **trùng hoặc nhảy tin** mỗi khi có tin nhắn mới xen vào trong lúc người dùng đang cuộn lên.

### Trigger PostgreSQL quản lý `search_vector` và xóa mềm
- **Quyết định:** Tạo hàm `immutable_unaccent(text)` bọc `public.unaccent` và trigger `BEFORE INSERT OR UPDATE OF body, deleted_at` tự động cập nhật `search_vector`; khi đặt `deleted_at` thì xóa trắng `body = ''` và `search_vector = NULL` nhưng giữ nguyên `seq`.
- **Lý do:** Đảm bảo tin nhắn đã xóa mềm không bao giờ xuất hiện lại trong kết quả tìm kiếm toàn văn (Phase 10) và không làm hụt dãy số `seq` của kênh.

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| `FOR UPDATE` + `UPDATE channels SET last_seq = last_seq + 1 RETURNING last_seq` | Trùng `seq` hoặc hụt `seq` khi 50 luồng gửi tin đồng thời vào 1 kênh |
| `UNIQUE (channel_id, sender_id, client_msg_id)` + kiểm tra lại dưới khóa | Retry mạng tạo ra 2 tin nhắn giống hệt nhau hoặc làm nhảy cóc `last_seq` |
| FK kép `(channel_id, parent_id)` trỏ tới `messages (channel_id, id)` | Trả lời thread chéo sang một kênh khác |
| Keyset pagination theo `seq` (`beforeSeq` / `afterSeq`) | Chậm ở trang sâu (`OFFSET`) và trùng/nhảy tin khi có tin mới đến lúc cuộn |
| Trigger xóa `body = ''`, `search_vector = NULL` khi đặt `deleted_at` | Tin nhắn đã xóa vẫn còn nội dung hoặc bị tìm thấy qua full-text search |
| `ChannelAccessGuard.requireCanSend` trước khi gửi/sửa | Người ngoài kênh gửi trộm tin hoặc gửi tin vào kênh đã lưu trữ |

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao không dùng `created_at` (timestamp) để sắp xếp thứ tự tin nhắn và phát hiện mất tin sau khi nối lại?
2. Tại sao `MessageService.sendMessage` vừa kiểm tra `client_msg_id` ở ngoài khóa, vừa kiểm tra lại một lần nữa sau khi gọi `lockChannelRow(channelId)`?
3. Nếu một transaction tăng `channels.last_seq` lên `10` rồi bước `INSERT INTO messages` bị lỗi và rollback, `last_seq` trong PostgreSQL sẽ là `9` hay `10`? So sánh với PostgreSQL `SEQUENCE` (`nextval`)?
4. Keyset pagination (`WHERE seq < :beforeSeq ORDER BY seq DESC LIMIT 41`) có 2 ưu điểm cốt lõi nào so với `OFFSET / LIMIT`?
5. Tại sao phải lấy `limit + 1` dòng khi phân trang thay vì chạy thêm 1 câu `SELECT COUNT(*)`?
6. Tại sao PostgreSQL yêu cầu bọc `unaccent` trong một hàm `IMMUTABLE` khi dùng với index hoặc biểu thức tìm kiếm?
7. Khi xóa mềm một tin nhắn (`deleted_at = now()`), vì sao ta vẫn giữ lại dòng đó với nguyên giá trị `seq` thay vì xóa cứng (`DELETE`)?
8. Đánh đổi hiệu năng (trade-off) của việc khóa dòng `channels` mỗi lần gửi tin là gì, và dự án dự định xử lý thế nào?

---

## Đáp án

1. Timestamp có thể bị lệch giữa nhiều server backend, có thể trùng nhau ở cùng mili-giây, và không cho biết có tin nhắn nào nằm giữa 2 mốc thời gian bị rớt mất hay không. `seq` tăng nguyên tử `1, 2, 3...` giúp phát hiện hụt tin ngay lập tức.
2. Fast path ngoài khóa giúp retry nhanh không cần chờ khóa nếu tin đã commit từ trước; kiểm tra lần 2 sau `FOR UPDATE` xử lý trường hợp 2 request trùng `client_msg_id` đến đúng cùng lúc (cả 2 qua fast path, request 2 chờ request 1 commit rồi thấy ngay bản ghi đã tạo, tránh tăng oan `last_seq`).
3. `last_seq` quay về `9` vì `UPDATE` thông thường bị rollback cùng transaction (không hụt `seq`). Ngược lại, PostgreSQL `SEQUENCE` (`nextval`) **không rollback** nên sẽ tạo ra lỗ hổng `seq` khi transaction fail.
4. (1) Tốc độ ổn định `O(log N)` nhờ index `(channel_id, seq)` ở bất kỳ độ sâu lịch sử nào; (2) Không bị trượt/lặp bản ghi khi có tin mới chèn vào trong lúc đang phân trang.
5. Để biết ngay còn trang tiếp theo hay không (`raw.size() > limit`) chỉ trong **1 truy vấn duy nhất**, tránh tốn chi phí `COUNT(*)` trên bảng tin nhắn lớn.
6. Hàm `unaccent(text)` mặc định của PostgreSQL được đánh dấu `STABLE` (vì phụ thuộc từ điển cấu hình theo `search_path`). Bọc bằng dạng 2 tham số `public.unaccent('public.unaccent'::regdictionary, $1)` giúp cố định từ điển và khai báo `IMMUTABLE` an toàn.
7. Giữ lại `seq` để không tạo khoảng trống giả (khiến cơ chế phát hiện hụt `seq` ở Phase 6 tưởng nhầm là mất tin) và để giữ nguyên ngữ cảnh của thread/reply gắn với tin đó.
8. Kênh quá đông người gửi cùng lúc sẽ tranh chấp khóa dòng `channels` (tăng độ trễ p95/p99). Theo nguyên tắc *"đo trước khi tối ưu"*, dự án giữ thiết kế đúng đắn đơn giản này trước và sẽ đo thực tế bằng **k6** ở Phase 14.
