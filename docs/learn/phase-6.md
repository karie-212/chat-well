# Phase 6 - Đồng bộ sau nối lại, Trạng thái đọc, Typing và Online Presence

## 1. Luồng phát hiện hụt `seq` (Gap Detection) và Trạng thái tạm trên Redis TTL

```mermaid
sequenceDiagram
    participant C as Client (đang có lastSeq = 10)
    participant WS as STOMP WebSocket
    participant API as REST API
    participant PG as PostgreSQL
    participant RD as Redis 7 (TTL + Pub/Sub)

    Note over C,WS: Mất mạng - kênh nhận thêm seq 11, 12, 13
    WS--xC: Mất kết nối
    WS->>C: Reconnect thành công (connectEpoch++) hoặc nhận event seq = 14 (> 10 + 1)
    C->>API: GET /api/channels/{id}/messages?afterSeq=10&limit=100
    API->>PG: SELECT * FROM messages WHERE channel_id=? AND seq > 10 ORDER BY seq ASC
    PG-->>API: [11, 12, 13, 14]
    API-->>C: Khử trùng theo seq, hiển thị đủ 10..14 không mất, không trùng

    C->>API: POST /api/channels/{id}/read { seq: 14 }
    API->>PG: UPDATE channel_members SET last_read_seq = LEAST(GREATEST(last_read_seq, 14), c.last_seq)

    Note over C,RD: Dữ liệu ngắn hạn - KHÔNG ghi PostgreSQL
    C->>WS: STOMP SEND /app/channels/{id}/typing (throttle 2.5s)
    WS->>RD: SET chatwell:typing:{ch}:{u} 1 EX 4 + PUBLISH chatwell:typing-events
    C->>WS: STOMP SEND /app/presence/heartbeat (mỗi 20s)
    WS->>RD: SET chatwell:presence:user:{u} 1 EX 35 + PUBLISH chatwell:presence-events
```

## 2. Giải thích các quyết định kỹ thuật

### At-least-once Delivery + Phát hiện hụt `seq` và Khử trùng phía client
- **Quyết định:** Kết hợp 3 chốt an toàn ở client (`ChatPane.tsx`):
  1. **Reconnect Catch-up:** Mỗi khi `connectEpoch` tăng (WebSocket vừa nối lại), client tự gọi `GET /api/channels/{id}/messages?afterSeq={lastSeq}`.
  2. **Gap Detection:** Nếu nhận được event realtime có `seq > lastSeq + 1`, client lập tức tải bù từ `afterSeq = lastSeq`.
  3. **Deduplication:** Toàn bộ danh sách tin nhắn được gom vào `Map<seq, ChatMessage>` và sắp xếp tăng dần theo `seq`.
- **Lý do:** WebSocket/Redis Pub/Sub là kênh gửi *fire-and-forget* (không lưu hàng đợi cho client offline). Nhờ có `seq` liên tục ở PostgreSQL, chỉ cần 1 truy vấn `afterSeq` là đảm bảo không bao giờ mất tin và không bao giờ hiện tin trùng.

### Cập nhật `last_read_seq` bằng `LEAST(GREATEST(last_read_seq, :seq), c.last_seq)`
- **Quyết định:** Một câu `UPDATE ... FROM channels` duy nhất ở PostgreSQL:
  - `GREATEST(cm.last_read_seq, :seq)` đảm bảo trạng thái đã đọc **chỉ tiến lên, không bao giờ lùi** (tránh trường hợp request cũ đến trễ hoặc tab khác ở thiết bị cũ ghi đè lùi `last_read_seq`).
  - `LEAST(..., c.last_seq)` đảm bảo client ác ý gửi `seq = 999999` cũng không thể đẩy `last_read_seq` vượt quá số tin thật của kênh (nếu không sẽ làm `unreadCount` âm hoặc bỏ lỡ toàn bộ tin tương lai).

### Typing và Online Presence lưu hoàn toàn trên Redis TTL (không ghi PostgreSQL)
- **Quyết định:**
  - Typing: `SET ... EX 4` (tự hết hạn sau 4 giây) và Redis Pub/Sub `/topic/channels/{id}/typing`.
  - Presence: Heartbeat 20s gọi `SET ... EX 35` (tự offline nếu client rớt mạng đột ngột mà không kịp gửi frame `DISCONNECT`), kết hợp `SessionDisconnectEvent` xóa ngay key khi đóng tab cuối cùng và `MGET` 1 lần duy nhất cho danh sách thành viên workspace.
- **Cách khác tệ ở đâu:** Nếu ghi typing hoặc heartbeat 20 giây/lần vào PostgreSQL với 10.000 người dùng sẽ sinh 500 lệnh `UPDATE/giây` vô ích, làm phình WAL và tốn I/O của database chính.

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| Reconnect Catch-up + Gap Detection (`seq > lastSeq + 1`) | Mất tin nhắn xảy ra trong khoảng thời gian client bị rớt mạng |
| Khử trùng theo `seq` ở client (`Map<seq, Message>`) | Hiện 2 tin nhắn giống nhau khi vừa nhận realtime vừa tải bù `afterSeq` |
| `GREATEST(cm.last_read_seq, :seq)` | Request mạng đến chậm hoặc tab cũ làm lùi trạng thái đã đọc |
| `LEAST(..., c.last_seq)` | Client gửi `seq` giả cực lớn làm tắt toàn bộ đếm tin chưa đọc trong tương lai |
| Cập nhật `last_read_seq` cho người gửi ngay khi gửi tin | Người gửi tự thấy badge "1 tin chưa đọc" từ chính tin mình vừa gửi |
| Lưu Typing và Presence trên Redis TTL thay vì DB | Quá tải ghi PostgreSQL và trạng thái "Online mãi mãi" khi mất điện/tắt máy đột ngột |
| Kiểm tra quyền `workspace_members` ở `SUBSCRIBE /topic/workspaces/{id}/presence` | Người ngoài theo dõi trạng thái online/offline của thành viên workspace khác |

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao Redis Pub/Sub + STOMP đơn thuần không đủ để đảm bảo "không mất tin khi rớt mạng"?
2. `ChatPane` dùng 2 điều kiện nào để biết cần gọi `GET /api/channels/{id}/messages?afterSeq=...`?
3. Giải thích tác dụng của từng hàm `GREATEST(...)` và `LEAST(...)` trong câu lệnh cập nhật `last_read_seq`.
4. Điều gì sẽ xảy ra nếu ta không dùng `LEAST(..., c.last_seq)` và một client gửi `POST /read { seq: 1000000 }`?
5. Tại sao heartbeat gửi mỗi **20 giây** nhưng TTL của key Redis Presence lại đặt là **35 giây** (lớn hơn 20 giây)?
6. Trong `PresenceDisconnectListener`, tại sao cần kiểm tra `hasOtherSessions` trước khi đánh dấu user offline?
7. Tại sao `PresenceService.listOnlineUserIds` dùng `redisTemplate.opsForValue().multiGet(keys)` thay vì gọi `hasKey` trong vòng lặp `for`?
8. Vì sao `ChatPane` cần throttle sự kiện `publishTyping` (ví dụ 2.5 giây một lần) thay vì gửi ở mỗi phím bấm (`onChange`)?

---

## Đáp án

1. Vì Redis Pub/Sub là giao thức *fire-and-forget*: tin phát ra trong lúc client mất kết nối sẽ bị bỏ qua vĩnh viễn trên đường truyền realtime; cần kết hợp lịch sử `seq` trong PostgreSQL để tải bù.
2. (1) Ngay khi STOMP vừa reconnect (`connectEpoch` tăng), và (2) Khi nhận được sự kiện realtime có `seq > lastSeq + 1` (phát hiện khoảng trống).
3. `GREATEST` giữ trạng thái đọc đơn điệu tăng (không bao giờ lùi); `LEAST` kẹp giá trị tối đa bằng `channels.last_seq` hiện tại của kênh.
4. `last_read_seq` sẽ bị đặt thành `1000000`, khiến 999.990 tin nhắn mới gửi sau này đều cho ra `last_seq - last_read_seq <= 0` (user mất hoàn toàn thông báo tin chưa đọc).
5. Để có biên dự phòng (~15 giây) cho độ trễ mạng hoặc jitter của timer trình duyệt, tránh trạng thái online bị nhấp nháy bật/tắt liên tục, đồng thời vẫn tự hết hạn sau tối đa 35 giây nếu mất kết nối đột ngột.
6. Một user có thể mở ứng dụng trên 2 tab (hoặc máy tính + điện thoại); nếu chỉ đóng 1 tab mà tab kia vẫn kết nối STOMP thì user vẫn đang online.
7. `MGET` gom toàn bộ kiểm tra thành **1 round-trip mạng duy nhất** tới Redis thay vì N round-trip riêng lẻ (tránh vấn đề N+1 trên Redis).
8. Để tránh gửi hàng chục frame STOMP + lệnh Redis `SET` mỗi giây khi người dùng gõ nhanh, trong khi trạng thái typing phía người nhận vẫn giữ mượt trong 4 giây.
