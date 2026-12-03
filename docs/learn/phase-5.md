# Phase 5 — Realtime STOMP, `@TransactionalEventListener(AFTER_COMMIT)` & Redis Pub/Sub

## 1. Luồng gửi tin & Fan-out đa instance qua Redis Pub/Sub

```mermaid
sequenceDiagram
    participant C1 as Client 1 (Instance 1)
    participant Int as StompAuthChannelInterceptor
    participant Svc as MessageService (@Transactional)
    participant DB as PostgreSQL
    participant Pub as RealtimeEventPublisher (AFTER_COMMIT)
    participant RD as Redis Pub/Sub (chatwell:channel-events)
    participant Sub as RedisChannelEventSubscriber (Instance 1 & 2)
    participant C2 as Client 2 (Instance 2)

    C1->>Int: STOMP CONNECT (Authorization: Bearer JWT)
    Int-->>C1: Gắn Principal(userId) nếu JWT hợp lệ
    C1->>Int: STOMP SUBSCRIBE /topic/channels/{id}
    Int->>DB: ChannelAccessGuard.requireCanAccess(userId, id)

    C1->>C1: Optimistic UI (hiển thị tin tạm với clientMsgId)
    C1->>Int: STOMP SEND /app/channels/{id}/messages
    Int->>DB: ChannelAccessGuard.requireCanSend(userId, id)
    Int->>Svc: MessageStompController -> MessageService.sendMessage()
    Svc->>DB: Lock channel -> seq++ -> INSERT messages -> publishEvent(MessageEvent)
    Svc->>DB: COMMIT
    Note over Pub: Chỉ chạy SAU KHI DB COMMIT thành công
    Pub->>RD: PUBLISH chatwell:channel-events (JSON MessageEvent)
    RD-->>Sub: Broadcast tới mọi instance backend
    Sub-->>C1: STOMP MESSAGE /topic/channels/{id} (khớp clientMsgId -> xác nhận đã gửi)
    Sub-->>C2: STOMP MESSAGE /topic/channels/{id} (hiển thị ngay lập tức theo seq)
```

## 2. Giải thích các quyết định kỹ thuật

### Xác thực ở `CONNECT`, kiểm quyền ở `SUBSCRIBE` và `SEND`
* **Quyết định:** HTTP handshake `/ws` cho phép upgrade, còn toàn bộ xác thực JWT diễn ra ở frame STOMP `CONNECT` trong `StompAuthChannelInterceptor`; mọi frame `SUBSCRIBE` và `SEND` đều kiểm tra lại quyền qua `ChannelAccessGuard`.
* **Cách khác tệ ở đâu:** Truyền JWT lên query string (`/ws?token=...`) dễ làm lộ token vào access log của Nginx/Load Balancer và lịch sử trình duyệt. Nếu chỉ kiểm tra đăng nhập ở `CONNECT` mà bỏ qua `SUBSCRIBE`, bất kỳ user nào đã đăng nhập cũng có thể nghe trộm kênh `PRIVATE` hoặc `DM` của người khác chỉ bằng cách đoán/biết `channelId`.

### `@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)`
* **Quyết định:** `MessageService` chỉ gọi `ApplicationEventPublisher.publishEvent(...)` trong transaction; `RealtimeEventPublisher` hứng sự kiện ở pha `AFTER_COMMIT` rồi mới đẩy lên Redis Pub/Sub.
* **Cách khác tệ ở đâu:** Nếu gửi thẳng lên WebSocket/Redis ngay trong `MessageService` trước khi transaction commit:
  1. Transaction có thể rollback sau đó → người nhận thấy **tin nhắn ma** không tồn tại trong DB.
  2. Người nhận nhận được event và gọi API ngay lập tức nhưng chưa đọc thấy bản ghi vì transaction gửi vẫn chưa commit.

### Fan-out qua Redis Pub/Sub thay vì gửi trực tiếp bằng `SimpMessagingTemplate`
* **Quyết định:** Luôn đi qua Redis Pub/Sub (`chatwell:channel-events`) trước khi `RedisChannelEventSubscriber` gọi `SimpMessagingTemplate.convertAndSend(...)`.
* **Lý do:** `SimpleBroker` trong Spring chỉ giữ danh sách kết nối WebSocket nằm trong RAM của **1 instance**. Khi chạy 2 instance sau Load Balancer (Phase 14), người gửi nối vào Instance 1 nhưng người nhận nối vào Instance 2 — Redis Pub/Sub đảm bảo mọi instance đều nhận được sự kiện để đẩy đúng tới các client của mình.

### Dùng chung 1 `MessageService` cho cả REST và STOMP `SEND`
* **Quyết định:** `MessageStompController` gọi thẳng `MessageService.sendMessage(...)` giống hệt `MessageController`.
* **Lý do:** Nghiệp vụ (kiểm quyền, khóa dòng `channels`, gán `seq`, idempotency `client_msg_id`, lưu DB, phát sự kiện) không bị nhân đôi hay lệch nhau giữa 2 kênh truyền.

### Optimistic UI & khử trùng theo `clientMsgId`
* **Quyết định:** Client tạo `clientMsgId = crypto.randomUUID()` ngay lúc bấm gửi, hiển thị ngay tin tạm trạng thái "Đang gửi..." ở cuối danh sách; khi nhận event `CREATED` từ STOMP có trùng `clientMsgId`, xóa tin tạm và chèn tin thật có `seq`.
* **Lý do:** Cảm giác phản hồi tức thì (0ms) ngay cả khi mạng có độ trễ vài trăm mili-giây, đồng thời đảm bảo nếu mạng rớt giữa chừng vẫn có thể retry an toàn bằng đúng `clientMsgId` đó.

## 3. Bảng quy tắc → Lỗi nó chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| Xác thực JWT trong STOMP `CONNECT` header thay vì URL query | Rò rỉ access token trong HTTP access log / proxy log |
| Kiểm tra `ChannelAccessGuard` ở cả `SUBSCRIBE` và `SEND` | Nghe trộm kênh `PRIVATE`/`DM` hoặc gửi tin vào kênh không thuộc quyền / đã archive |
| Phát sự kiện ở `TransactionPhase.AFTER_COMMIT` | Tin nhắn ma khi DB transaction bị rollback |
| Chỉ phát `CREATED` khi `created == true` | Bắn trùng sự kiện realtime khi client retry cùng `client_msg_id` |
| Fan-out qua Redis Pub/Sub | Mất tin realtime khi người gửi và người nhận nối vào 2 instance backend khác nhau |
| Optimistic UI khớp theo `clientMsgId` | Nhảy đôi (duplicate) tin nhắn trên màn hình người gửi khi event thật quay về |

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao `SecurityConfig` cho phép `GET /ws` (`permitAll`) nhưng hệ thống vẫn không bị lộ dữ liệu WebSocket cho người chưa đăng nhập?
2. Điều gì xảy ra nếu ta kiểm tra quyền ở `CONNECT` nhưng quên kiểm tra ở `SUBSCRIBE`?
3. Giải thích khác biệt giữa `@EventListener` thường và `@TransactionalEventListener(phase = AFTER_COMMIT)` khi transaction bị rollback.
4. Tại sao `MessageService.sendMessage` chỉ gọi `eventPublisher.publishEvent(...)` khi `created == true` (không gọi khi replay idempotent)?
5. Nếu ứng dụng chạy trên 2 instance Spring Boot sau Load Balancer mà không có Redis Pub/Sub (chỉ dùng `SimpMessagingTemplate` với `SimpleBroker`), hiện tượng gì sẽ xảy ra?
6. Khi client gửi tin qua STOMP `SEND` trong lúc mạng ổn định, nhưng nếu WebSocket tạm rớt thì `ChatPane` xử lý thế nào?
7. Trong `stompClient.ts`, tại sao cần giữ danh sách `channelListeners` và tự `attachStompSub` lại trong callback `onConnect`?
8. Tại sao khi `RealtimeEventPublisher` gặp lỗi serialize hoặc lỗi Redis, nó chỉ log `channelId` và exception chứ tuyệt đối không log `event.message().body()`?

---

## Đáp án

1. `GET /ws` chỉ thực hiện nâng cấp giao thức TCP sang WebSocket; ngay frame STOMP đầu tiên (`CONNECT`), `StompAuthChannelInterceptor` bắt buộc phải có header `Authorization: Bearer <jwt>` hợp lệ, nếu thiếu hoặc sai sẽ ném `MessagingException` ngắt phiên ngay.
2. Bất kỳ người dùng nào đã đăng nhập đều có thể gửi frame `SUBSCRIBE /topic/channels/{id}` tới kênh riêng tư hoặc DM của người khác và đọc toàn bộ tin nhắn phát realtime của kênh đó.
3. `@EventListener` chạy đồng bộ ngay trong transaction (nếu sau đó transaction rollback, sự kiện vẫn đã phát đi tạo tin nhắn ma); `@TransactionalEventListener(AFTER_COMMIT)` chỉ chạy sau khi DB đã commit thành công, rollback sẽ không bao giờ chạy.
4. Khi client retry cùng `client_msg_id`, tin nhắn đã được tạo và broadcast từ lần đầu; không phát lại sự kiện giúp tránh làm nhiễu các subscriber khác.
5. Client nối vào Instance 2 sẽ không nhận được tin nhắn do client ở Instance 1 gửi vì `SimpleBroker` chỉ biết các kết nối WebSocket nằm trong bộ nhớ của chính instance đó.
6. `publishChannelMessage` trả về `false` khi STOMP chưa kết nối, và `ChatPane` tự động fallback sang REST `POST /api/channels/{id}/messages` với đúng `clientMsgId` đó.
7. Khi WebSocket mất mạng và tự reconnect, server tạo một phiên STOMP mới tinh (mất hết các subscription cũ). Lưu danh sách listener và tự subscribe lại trong `onConnect` đảm bảo người dùng tiếp tục nhận tin realtime sau khi có mạng lại.
8. Tuân thủ nguyên tắc bảo mật/quyền riêng tư cứng trong `CLAUDE.md`: không bao giờ ghi nội dung tin nhắn người dùng, mật khẩu hay token vào file log.
