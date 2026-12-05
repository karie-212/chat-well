# Phase 1 - Danh tính (Identity & Refresh Token Rotation)

## 1. Luồng xác thực, xoay vòng Refresh Token và phát hiện dùng lại

```mermaid
sequenceDiagram
    participant C as Client (React)
    participant A as AuthController / AuthService
    participant DB as PostgreSQL (users, refresh_tokens)

    C->>A: POST /api/auth/login (email, password)
    A->>DB: Kiểm tra email, BCrypt, status ACTIVE
    A->>DB: Lưu hash(RT1) với family_id = F1
    A-->>C: 200 { accessToken (15m) } + Cookie httpOnly(RT1)

    Note over C,DB: Sau 15 phút, accessToken hết hạn
    C->>A: POST /api/auth/refresh (Cookie: RT1)
    A->>DB: SELECT ... FOR UPDATE theo hash(RT1)
    alt RT1 chưa dùng (used_at IS NULL)
        A->>DB: Đặt RT1.used_at = now()
        A->>DB: Tạo hash(RT2) cùng family_id = F1
        A-->>C: 200 { accessToken mới } + Cookie httpOnly(RT2)
    else RT1 đã dùng (used_at != NULL) - Bị đánh cắp
        A->>DB: UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = F1
        A-->>C: 401 REFRESH_TOKEN_REUSED (cả RT2 cũng vô hiệu)
    end
```

## 2. Giải thích các quyết định kỹ thuật

### Access Token trong bộ nhớ + Refresh Token trong Cookie `httpOnly`
- **Quyết định:** Access Token (15 phút) giữ ở biến JS trong RAM (`httpClient.ts`), còn Refresh Token (7 ngày) nằm trong cookie `httpOnly`, `SameSite=Lax`, `Path=/api/auth`.
- **Lý do:** Nếu lưu Access/Refresh Token ở `localStorage`, một lỗ hổng XSS có thể đọc trộm token dài hạn. Cookie `httpOnly` không thể bị JavaScript đọc; `Path=/api/auth` giới hạn cookie chỉ gửi kèm khi gọi `/api/auth/refresh` hoặc `/api/auth/logout`.

### Chỉ lưu `SHA-256(refresh_token)` trong DB
- **Quyết định:** Không lưu refresh token thô vào bảng `refresh_tokens`, chỉ lưu `token_hash`.
- **Lý do:** Nếu bản sao lưu DB bị rò rỉ, kẻ tấn công vẫn không thể dùng `token_hash` để gọi `/api/auth/refresh`.

### Xoay vòng và Thu hồi cả `family_id` (`noRollbackFor = DomainException.class`)
- **Quyết định:** Mỗi lần `/api/auth/refresh`, token cũ bị đánh dấu `used_at` và sinh token mới cùng `family_id`. Nếu token có `used_at != null` bị gửi lại, hệ thống thu hồi toàn bộ `family_id` đó.
- **Lý do và Bẫy kỹ thuật:** Mặc định `@Transactional` của Spring sẽ **rollback** khi ném `RuntimeException`. Nếu không khai báo `noRollbackFor = DomainException.class`, câu lệnh `revokeFamily(...)` sẽ bị rollback ngay khi ném `401 REFRESH_TOKEN_REUSED`, khiến kẻ tấn công vẫn dùng tiếp được token mới. Ngoài ra cần `PESSIMISTIC_WRITE` (`FOR UPDATE`) ở DB và deduplicate promise ở frontend (`httpClient.ts`) để tránh 2 request song song tự kích hoạt nhầm reuse detection.

### `UNIQUE (lower(email))` ở PostgreSQL
- **Quyết định:** Chuẩn hóa email về chữ thường ở service và ép `UNIQUE (lower(email))` ở DB.
- **Lý do:** Ngăn đăng ký trùng email khác hoa/thường (`Alice@x.com` so với `alice@x.com`) ở mọi đường vào.

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| `UNIQUE (lower(email))` | Hai tài khoản trùng email chỉ khác chữ hoa/thường |
| `CHECK (system_role = 'BOT' OR password_hash IS NOT NULL)` | Tạo user thật không có mật khẩu |
| Lưu `SHA-256(refresh_token)` thay vì token thô | Chiếm quyền phiên đăng nhập nếu lộ dữ liệu DB |
| Access token trong RAM, Refresh token trong cookie `httpOnly` | XSS đọc trộm token dài hạn từ `localStorage` |
| `@Transactional(noRollbackFor = DomainException.class)` + `revokeFamily` | Lệnh thu hồi cả family bị rollback khi ném `401 REFRESH_TOKEN_REUSED` |
| `PESSIMISTIC_WRITE` + deduplicate `refreshPromise` ở frontend | Hai request `401` đồng thời gây race condition và thu hồi nhầm phiên hợp lệ |

## 4. 8 câu hỏi tự kiểm tra

1. Tại sao Access Token chỉ nên sống ngắn (ví dụ 15 phút) còn Refresh Token sống dài hơn (7 ngày)?
2. Cookie `httpOnly` giúp chống loại tấn công nào, và không tự chống được loại tấn công nào?
3. Tại sao lại dùng `SHA-256` cho refresh token thay vì `BCrypt` như mật khẩu?
4. `family_id` trong bảng `refresh_tokens` dùng để giải quyết bài toán gì?
5. Điều gì xảy ra nếu trong `AuthService.refresh()` ta quên `noRollbackFor = DomainException.class` khi phát hiện reuse?
6. Tại sao ở frontend `httpClient.ts` cần gộp chung 1 `refreshPromise` khi nhiều API cùng lúc nhận `401`?
7. Ý nghĩa của `Path=/api/auth` trên cookie `refresh_token` là gì?
8. Vì sao `SecurityConfig` cấu hình `SessionCreationPolicy.STATELESS` và tự viết `AuthenticationEntryPoint`?

---

## Đáp án

1. Access Token không thu hồi tức thời được (stateless JWT), nên sống ngắn để giảm thiệt hại nếu lộ; Refresh Token lưu trạng thái trong DB nên có thể thu hồi ngay khi phát hiện bất thường hoặc khi logout.
2. `httpOnly` chống JavaScript (XSS) đọc cookie, nhưng không tự chống CSRF (cần kết hợp `SameSite=Lax`/`Strict` hoặc CSRF token).
3. Refresh token đã là chuỗi ngẫu nhiên 256-bit entropy cao (không phải mật khẩu ngắn do người dùng đặt), và ta cần tra cứu trực tiếp theo `token_hash` (`WHERE token_hash = ?`), điều mà `BCrypt` (có salt ngẫu nhiên mỗi lần băm) không làm được.
4. Gom chuỗi các refresh token được xoay vòng từ cùng một lần đăng nhập; khi phát hiện một token cũ bị dùng lại, có thể thu hồi ngay cả token mới nhất thuộc cùng phiên đăng nhập đó.
5. Spring sẽ rollback transaction khi `DomainException` bị ném ra, làm mất tác dụng của câu lệnh `UPDATE ... SET revoked_at = now()`, khiến token mới nhất trong family vẫn dùng được.
6. Nếu 2 request song song cùng nhận `401` và đều tự gọi `/api/auth/refresh` với cùng cookie cũ, request thứ nhất xoay token và đánh dấu `used_at`, request thứ hai gửi lại token cũ sẽ kích hoạt nhầm reuse detection và làm văng user.
7. Trình duyệt chỉ gửi cookie `refresh_token` khi gọi các endpoint dưới `/api/auth/**`, không gửi kèm ở mọi request API bình thường.
8. API dùng JWT Bearer (không dùng JSESSIONID trên server), và tự viết `AuthenticationEntryPoint` để lỗi `401` trả về đúng format `ProblemDetail` RFC 7807 giống phần còn lại của hệ thống.
