# Phase 2 - Workspace và Lời mời (Atomic Invite & Phân quyền theo tài nguyên)

## 1. Chống Race Condition khi chấp nhận lời mời (`UPDATE` có điều kiện)

```mermaid
sequenceDiagram
    participant U1 as User A (Thread 1)
    participant U2 as User B (Thread 2)
    participant S as WorkspaceService
    participant DB as PostgreSQL (invites, max_uses = 1)

    par Gửi đồng thời
        U1->>S: POST /api/invites/{token}/accept
        U2->>S: POST /api/invites/{token}/accept
    end

    S->>DB: Tx1: UPDATE invites SET used_count = used_count + 1 WHERE id=? AND used_count < max_uses ...
    S->>DB: Tx2: UPDATE invites SET used_count = used_count + 1 WHERE id=? AND used_count < max_uses ...
    Note over DB: PostgreSQL khóa dòng (row lock) cho Tx1; Tx2 phải chờ Tx1 commit
    DB-->>S: Tx1: 1 row updated (used_count = 1), INSERT workspace_members, COMMIT
    Note over DB: Tx2 kiểm tra lại điều kiện WHERE (1 < 1 là FALSE)
    DB-->>S: Tx2: 0 rows updated
    S-->>U1: 200 OK (đã vào workspace)
    S-->>U2: 409 INVITE_UNAVAILABLE (hết lượt)
```

## 2. Giải thích các quyết định kỹ thuật

### `UPDATE` nguyên tử thay vì đọc-kiểm-tra-ghi (Check-Then-Act)
- **Quyết định:** Tăng `used_count` bằng 1 câu SQL duy nhất `UPDATE invites SET used_count = used_count + 1 WHERE id = :id AND used_count < max_uses AND expires_at > :now AND revoked_at IS NULL`, kiểm tra số dòng bị ảnh hưởng (`== 1`).
- **Cách khác tệ ở đâu:** Nếu viết `if (invite.getUsedCount() < invite.getMaxUses()) { invite.setUsedCount(usedCount + 1); save(invite); }`, hai request chạy đồng thời cùng đọc `used_count = 0`, cả hai đều qua `if` và cùng chèn thành viên vào workspace (vượt quá `max_uses`).

### Partial Unique Index cho `workspaces.slug`
- **Quyết định:** `CREATE UNIQUE INDEX uq_workspaces_slug_active ON workspaces (slug) WHERE deleted_at IS NULL;`
- **Lý do:** Vì workspace dùng xóa mềm (`deleted_at`), nếu đặt `UNIQUE (slug)` toàn bảng thì sau khi xóa workspace `acme`, không ai có thể tạo lại slug `acme`. Partial index chỉ ép duy nhất với các workspace đang hoạt động.

### Phân quyền theo tài nguyên (Resource-level Authorization)
- **Quyết định:** Mọi API dưới `/api/workspaces/{workspaceId}/...` đều tra `workspace_members` theo cặp `(workspaceId, jwt.sub)` và kiểm tra vai trò (`OWNER`/`ADMIN`/`MEMBER`).
- **Lý do:** Không tin `role` do client gửi lên hay chỉ kiểm tra đã đăng nhập; một user có thể là `OWNER` ở workspace A nhưng chỉ là `MEMBER` ở workspace B và không có quyền gì ở workspace C.

### Không đốt lượt lời mời nếu user đã là thành viên
- **Quyết định:** Kiểm tra `workspace_members` trước khi gọi `consumeUse(...)`. Nếu đã là thành viên thì trả về `WorkspaceSummary` ngay.
- **Lý do:** Nếu user bấm nhầm link mời lần 2, lời mời có `max_uses = 1` sẽ không bị mất oan lượt dùng.

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| `UPDATE ... WHERE used_count < max_uses` | Race condition vượt quá `max_uses` khi nhiều người bấm link mời cùng lúc |
| `CHECK (role IN ('ADMIN', 'MEMBER'))` trên `invites` | Lộ hoặc tạo lời mời tự cấp quyền `OWNER` |
| `UNIQUE (slug) WHERE deleted_at IS NULL` | Trùng slug đang hoạt động, nhưng vẫn cho dùng lại slug sau khi xóa mềm |
| Chỉ lưu `SHA-256(token)` trong `invites.token_hash` | Kẻ đọc trộm DB không lấy được raw invite token để tự tham gia workspace |
| Kiểm tra `workspace_members` ở mọi endpoint workspace | IDOR: user ở workspace khác truy cập danh sách thành viên hoặc tạo lời mời chéo workspace |

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao mô hình đọc-kiểm-tra-ghi (`findById`, kiểm tra `usedCount < maxUses`, rồi `save`) bị race condition ở mức cô lập mặc định `READ COMMITTED` của PostgreSQL?
2. Khi 2 transaction cùng chạy `UPDATE invites SET used_count = used_count + 1 WHERE id = ? AND used_count < max_uses`, PostgreSQL xử lý transaction thứ 2 như thế nào sau khi transaction thứ 1 commit?
3. Tại sao `invites` có cả `CHECK (used_count <= max_uses)` ở DB lẫn điều kiện `WHERE used_count < max_uses` trong câu `UPDATE`?
4. Partial unique index `UNIQUE (slug) WHERE deleted_at IS NULL` khác gì so với `UNIQUE (slug)` thông thường?
5. Tại sao trong `WorkspaceService.createWorkspace`, việc lưu `workspaces` và `workspace_members (OWNER)` phải nằm trong cùng một `@Transactional`?
6. Vì sao không cho phép tạo invite với vai trò `OWNER` ở cả tầng ứng dụng và tầng DB?
7. Điều gì xảy ra nếu ta quên kiểm tra `existingMember` trước khi gọi `consumeUse` trong `acceptInvite`?
8. Tại sao khi `WorkspaceService.acceptInvite` nhận 2 request song song cho invite `max_uses = 1`, một request trả `200` còn request kia trả `409` mà không cần `synchronized` trong Java?

---

## Đáp án

1. Ở `READ COMMITTED`, cả 2 transaction cùng đọc snapshot cũ (`used_count = 0`) trước khi bên nào ghi, nên cả 2 đều đi qua điều kiện `if` và cùng ghi đè/chèn thành viên.
2. Transaction 2 bị block ở row lock của dòng `invites` đó; khi Transaction 1 commit, PostgreSQL đánh giá lại mệnh đề `WHERE` trên phiên bản dòng mới nhất (`used_count = 1 < 1` là `FALSE`), nên Transaction 2 trả về `0 rows affected`.
3. `WHERE used_count < max_uses` cho ứng dụng xử lý nghiệp vụ mượt mà (`0 rows` trả `409`), còn `CHECK` ở DB là lớp phòng thủ cuối cùng đảm bảo không một câu SQL lỗi nào có thể đẩy `used_count` vượt `max_uses`.
4. Partial unique index chỉ kiểm tra tính duy nhất cho các bản ghi thỏa điều kiện `deleted_at IS NULL`, cho phép tái sử dụng `slug` của workspace đã xóa mềm.
5. Nếu lưu `workspaces` thành công nhưng lỗi khi lưu `workspace_members`, sẽ sinh ra workspace "mồ côi" không có `OWNER`; gom chung transaction đảm bảo cả hai cùng thành công hoặc cùng rollback.
6. Quyền `OWNER` gắn với `workspaces.owner_id` (quyền tối cao như xóa workspace, đổi vai trò) và không nên cấp hàng loạt qua link mời có thể bị chia sẻ ngoài ý muốn.
7. Người đã ở trong workspace bấm lại link mời sẽ làm tăng `used_count` (và sau đó fail lỗi trùng khóa chính `workspace_members`, hoặc mất lượt nếu không rollback).
8. Vì `synchronized` trong Java chỉ khóa trong 1 JVM (vô tác dụng khi chạy 2 instance backend ở Phase 14), còn row lock của `UPDATE` nằm ngay tại PostgreSQL nên đúng trên mọi số lượng instance.
