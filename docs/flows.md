# Các Luồng Nghiệp vụ & Kỹ thuật Cốt lõi (End-to-End Flows) — Chat-Well

> Tài liệu này trực quan hóa 7 luồng quan trọng nhất của **Chat-Well** bằng sơ đồ Mermaid, giúp bạn nắm rõ đường đi của dữ liệu từ Frontend → Backend → PostgreSQL / Redis / MinIO.

---

## Luồng 1: Đăng nhập, Xoay Refresh Token & Google OAuth2

### 1A. Refresh Token Rotation & Reuse Detection (Phase 1 — Đã làm)
```mermaid
sequenceDiagram
    participant UI as React (httpClient)
    participant API as AuthController / AuthService
    participant DB as PostgreSQL

    UI->>API: GET /api/workspaces (Bearer expiredJWT)
    API-->>UI: 401 Unauthorized
    Note over UI: Gộp nhiều 401 song song vào 1 refreshPromise
    UI->>API: POST /api/auth/refresh (Cookie: RT1)
    API->>DB: SELECT ... FOR UPDATE WHERE token_hash = sha256(RT1)
    alt RT1 hợp lệ & chưa dùng (used_at IS NULL)
        API->>DB: UPDATE RT1 SET used_at = now()
        API->>DB: INSERT RT2 (cùng family_id)
        API-->>UI: 200 { accessToken mới } + Set-Cookie(RT2)
        UI->>API: Retry GET /api/workspaces (Bearer freshJWT)
        API-->>UI: 200 OK
    else RT1 đã dùng (used_at != NULL) -> Nghi bị đánh cắp
        API->>DB: UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = ?
        Note over API,DB: Transaction commit lệnh revoke nhờ noRollbackFor = DomainException
        API-->>UI: 401 REFRESH_TOKEN_REUSED
        UI->>UI: Xóa accessToken, chuyển về /login
    end
```

### 1B. Đăng nhập Google / GitHub OAuth2 (Phase 12)
```mermaid
sequenceDiagram
    participant U as Browser
    participant App as Chat-Well Backend
    participant G as Google OAuth2
    participant DB as PostgreSQL

    U->>App: GET /oauth2/authorization/google
    App-->>U: 302 Redirect sang Google (kèm state + PKCE)
    U->>G: Đăng nhập & đồng ý quyền email/profile
    G-->>U: 302 Callback /login/oauth2/code/google?code=...&state=...
    U->>App: Gửi code + state
    App->>G: Đổi authorization code lấy ID Token / UserInfo
    App->>DB: Tìm oauth_accounts(GOOGLE, sub) hoặc khớp email đã xác minh
    App->>DB: Tạo/liên kết users + oauth_accounts + refresh_tokens (family mới)
    App-->>U: 302 Redirect về Frontend + Set-Cookie(httpOnly refresh_token)
    U->>App: POST /api/auth/refresh -> Lấy Access Token vào RAM
```

---

## Luồng 2: Chấp nhận lời mời Workspace nguyên tử (Phase 2 — Đã làm)

```mermaid
sequenceDiagram
    participant U1 as User A
    participant U2 as User B
    participant WS as WorkspaceService
    participant DB as PostgreSQL (invites: max_uses=1)

    par Bấm link mời cùng lúc
        U1->>WS: POST /api/invites/{token}/accept
        U2->>WS: POST /api/invites/{token}/accept
    end

    WS->>DB: Kiểm tra user đã là thành viên chưa (nếu rồi -> trả 200, không trừ lượt)
    WS->>DB: Tx1: UPDATE invites SET used_count = used_count + 1 WHERE id=? AND used_count < max_uses AND expires_at > now() AND revoked_at IS NULL
    WS->>DB: Tx2: UPDATE invites ... (chờ row lock của Tx1)
    DB-->>WS: Tx1: 1 row updated -> INSERT workspace_members -> COMMIT
    DB-->>WS: Tx2: Đánh giá lại WHERE (1 < 1 -> FALSE) -> 0 rows updated
    WS-->>U1: 200 OK (đã vào workspace)
    WS-->>U2: 409 INVITE_UNAVAILABLE
```

---

## Luồng 3: Gửi tin nhắn (`seq` nguyên tử) & Fan-out Realtime Đa Node (Phase 4 & 5)

```mermaid
sequenceDiagram
    participant C1 as Sender (nối Instance 1)
    participant App1 as Backend Instance 1
    participant DB as PostgreSQL
    participant RD as Redis Pub/Sub
    participant App2 as Backend Instance 2
    participant C2 as Receiver (nối Instance 2)

    C1->>C1: Sinh client_msg_id (UUID) & hiển thị Optimistic UI ("Đang gửi")
    C1->>App1: STOMP SEND /app/channels/{id}/messages (hoặc REST POST)
    App1->>App1: ChannelAccessGuard.requireCanSend(userId, channelId)

    rect rgb(30, 41, 59)
        Note over App1,DB: 1 Transaction duy nhất
        App1->>DB: Kiểm tra (channel_id, sender_id, client_msg_id) đã tồn tại chưa?
        App1->>DB: UPDATE channels SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq
        App1->>DB: INSERT INTO messages (..., seq, client_msg_id)
        App1->>DB: INSERT INTO outbox_events (nếu có @mention / reply / DM)
        App1->>DB: COMMIT
    end

    Note over App1: Chỉ chạy sau khi DB COMMIT thành công (@TransactionalEventListener AFTER_COMMIT)
    App1->>RD: PUBLISH channel:{id} { id, seq, client_msg_id, body, sender }
    RD-->>App1: Broadcast tới Instance 1
    RD-->>App2: Broadcast tới Instance 2
    App1-->>C1: STOMP MESSAGE /topic/channels/{id} (C1 khớp client_msg_id -> đổi sang "Đã gửi")
    App2-->>C2: STOMP MESSAGE /topic/channels/{id} (C2 hiển thị tin mới theo seq)
```

---

## Luồng 4: Rớt mạng, Phát hiện hụt `seq` & Tải bù không mất tin (Phase 6)

```mermaid
sequenceDiagram
    participant C as Client (đang có lastSeq = 10)
    participant WS as STOMP / WebSocket
    participant API as REST Messaging API
    participant DB as PostgreSQL

    Note over C,WS: Mạng bị ngắt; trong lúc đó kênh có thêm tin seq 11, 12, 13
    WS--xC: Mất kết nối
    Note over C,WS: Client tự reconnect + SUBSCRIBE lại /topic/channels/{id}
    WS-->>C: Nhận sự kiện realtime tin seq = 14
    C->>C: Phát hiện khoảng trống (14 > lastSeq + 1 = 11)!
    C->>API: GET /api/channels/{id}/messages?afterSeq=10&limit=50
    API->>DB: SELECT * FROM messages WHERE channel_id = ? AND seq > 10 ORDER BY seq ASC LIMIT 50
    DB-->>API: Trả về tin seq 11, 12, 13, 14
    API-->>C: 200 [11, 12, 13, 14]
    C->>C: Khử trùng theo seq (bỏ bản trùng 14), sắp xếp theo seq -> đủ 10..14
    C->>API: POST /api/channels/{id}/read { seq: 14 }
    API->>DB: UPDATE channel_members SET last_read_seq = LEAST(GREATEST(last_read_seq, 14), channel.last_seq)
```

---

## Luồng 5: Upload File / Avatar 2 bước lên MinIO (Phase 8)

```mermaid
sequenceDiagram
    participant C as Client
    participant API as FileService
    participant DB as PostgreSQL (files)
    participant S3 as MinIO

    C->>C: Tính kích thước & SHA-256 (hoặc đọc file <= 25MB)
    C->>API: POST /api/files/presign { sizeBytes, mimeType }
    API->>DB: INSERT files (status='PENDING', storage_key=...)
    API->>S3: Xin Presigned PUT URL (hết hạn sau vài phút)
    API-->>C: 201 { fileId, uploadUrl }

    C->>S3: HTTP PUT uploadUrl (stream file trực tiếp, không qua backend)
    S3-->>C: 200 OK

    C->>API: POST /api/files/{fileId}/complete
    API->>S3: Kiểm tra object tồn tại, đọc size & xác minh SHA-256
    API->>DB: UPDATE files SET status='READY', sha256=? WHERE id=?
    API-->>C: 200 { fileId, status: 'READY' }

    Note over C,API: Lúc này fileId mới được phép đính kèm vào tin nhắn, bài viết hoặc avatar
```

> **Dọn rác tự động:** Scheduled Job định kỳ quét `files WHERE status = 'PENDING' AND created_at < now() - interval '1 hour'`, xóa object trên MinIO (nếu có) và xóa bản ghi mồ côi.

---

## Luồng 6: Transactional Outbox & Web Push (Phase 9)

```mermaid
sequenceDiagram
    participant App as Nghiệp vụ (Chat / Post / Invite)
    participant DB as PostgreSQL
    participant W1 as Outbox Worker (Instance 1)
    participant W2 as Outbox Worker (Instance 2)
    participant Push as Browser Push Gateway

    App->>DB: Trong cùng Tx: INSERT messages/posts + INSERT outbox_events (processed_at = NULL)

    par 2 Worker quét song song
        W1->>DB: SELECT * FROM outbox_events WHERE processed_at IS NULL ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED
        W2->>DB: SELECT * FROM outbox_events WHERE processed_at IS NULL ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED
    end

    Note over DB: W1 khóa batch A; W2 bỏ qua batch A (SKIP LOCKED), lấy batch B -> không bao giờ xử lý trùng
    W1->>DB: INSERT INTO notifications ... ON CONFLICT DO NOTHING (idempotent)
    W1->>Push: Gửi Web Push tới các push_subscriptions của người nhận
    alt Gửi thành công
        W1->>DB: UPDATE outbox_events SET processed_at = now() WHERE id = ?
    else Lỗi tạm thời
        W1->>DB: UPDATE outbox_events SET attempts = attempts + 1 WHERE id = ? (thử lại đợt sau)
    end
```

---

## Luồng 7: Đăng bài Cộng đồng (Posts/Forum), Bình luận & Tìm kiếm (Phase 13)

```mermaid
sequenceDiagram
    participant A as Tác giả (Member)
    participant API as PostService
    participant DB as PostgreSQL
    participant B as Thành viên khác

    A->>API: POST /api/workspaces/{wsId}/posts { title, body, fileIds[] }
    API->>DB: Kiểm tra thuộc workspace & fileIds đều READY
    API->>DB: INSERT posts (trigger tự tạo search_vector = simple+unaccent(title+body)) + INSERT post_files
    API-->>A: 201 PostDetail

    B->>API: POST /api/posts/{postId}/comments { body, parentId? }
    API->>DB: Kiểm tra quyền workspace + INSERT post_comments + INSERT outbox_events (POST_COMMENT)
    API-->>B: 201 CommentResponse
    Note over DB: Outbox Worker tự tạo notification cho tác giả A + bắn Web Push

    B->>API: GET /api/workspaces/{wsId}/search?q=thong bao
    API->>DB: Tìm trên messages (kênh B được xem) & posts (workspace B thuộc về) bằng GIN(search_vector) @@ plainto_tsquery('simple', unaccent(:q))
    DB-->>API: Trả kết quả có dấu khớp không dấu ("Thông báo ...")
    API-->>B: 200 SearchResults
```
