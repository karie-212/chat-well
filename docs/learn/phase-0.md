# Phase 0 - Nền móng (Foundation)

## 1. Kiến trúc kiểm thử và xử lý lỗi nền tảng

```mermaid
flowchart LR
    Test["JUnit 5 Test (@SpringBootTest)"] -->|"Import"| TC["TestcontainersConfiguration"]
    TC -->|"@ServiceConnection"| PG["PostgreSQL 16 Container"]
    TC -->|"@ServiceConnection"| RD["Redis 7 Container"]
    Spring["Spring Boot Context"] -->|"Tự cấu hình datasource/redis"| PG
    Spring -->|"Tự cấu hình Redis"| RD
    Spring -->|"Flyway migrate (V1..Vn)"| PG
    Spring -->|"Hibernate ddl-auto=validate"| PG

    Client["HTTP Client"] -->|"Request lỗi"| Ctrl["Controller"]
    Ctrl -->|"Ném DomainException / Validation"| Advice["GlobalExceptionHandler (@RestControllerAdvice)"]
    Advice -->|"RFC 7807"| Resp["ProblemDetail (application/problem+json)"]
```

## 2. Giải thích các quyết định kỹ thuật

### Testcontainers + `@ServiceConnection`
- **Quyết định:** Dùng `TestcontainersConfiguration` gắn `@ServiceConnection` cho `PostgreSQLContainer` (`postgres:16-alpine`) và Redis (`redis:7-alpine`) thay vì H2 in-memory.
- **Lý do:** H2 không hỗ trợ các tính năng PostgreSQL đặc thù của Chat-Well (`unaccent`, `tsvector`, `GIN`, `FOR UPDATE SKIP LOCKED`, partial unique index, trigger). `@ServiceConnection` tự động inject URL/port/credentials động của container vào Spring Boot mà không cần cấu hình tay trong `application-test.yml`.

### `ddl-auto: validate` + Flyway
- **Quyết định:** Tắt tự động sinh bảng của Hibernate, mọi thay đổi schema đi qua Flyway và Hibernate chỉ kiểm tra khớp (`validate`).
- **Lý do:** Đảm bảo DB thật và entity Java không lệch nhau; mọi ràng buộc (`CHECK`, partial index, trigger) được quản lý có phiên bản.

### Chuẩn lỗi `ProblemDetail` (RFC 7807)
- **Quyết định:** Tạo `DomainException` và `GlobalExceptionHandler` trả về `ProblemDetail` (`application/problem+json`).
- **Lý do:** Frontend và các client khác nhận được cấu trúc lỗi đồng nhất (`status`, `title`, `detail`, `code`, `errors`). Lỗi không lường trước (`Exception.class`) trả về `500` với thông điệp chung, không làm lộ stacktrace hay thông tin nội bộ (URL DB, secret).

### Ghim tag Docker image MinIO
- **Quyết định:** Thay `minio/minio:latest` bằng tag phiên bản cụ thể (`RELEASE.2025-02-28T09-55-16Z`) trong `docker-compose.yml`.
- **Lý do:** Tag `latest` có thể thay đổi bất ngờ giữa các máy hoặc thời điểm pull, gây lỗi tương thích SDK hoặc hành vi khác nhau giữa dev và CI.

## 3. Bảng quy tắc và lỗi được chặn

| Quy tắc | Lỗi nó chặn |
|---|---|
| Test chạy bằng Testcontainers PostgreSQL 16 thật | Lỗi SQL/migration chỉ xảy ra trên PostgreSQL nhưng lọt qua H2 (partial index, trigger, `tsvector`) |
| `spring.jpa.hibernate.ddl-auto=validate` | Lệch schema giữa entity JPA và migration Flyway khi khởi động app |
| Ghim tag image Docker thay vì `latest` | "Máy tôi chạy được, máy bạn lỗi" do pull phải phiên bản image khác nhau |
| `GlobalExceptionHandler` ẩn chi tiết lỗi `500` | Rò rỉ chuỗi kết nối DB, stacktrace hoặc thông tin nội bộ ra response API |
| CI chạy đủ `lint` + `test` + `build` cho frontend | Code lỗi TypeScript hoặc hỏng bundle Vite vẫn được merge vào `main` |

## 4. 8 câu hỏi tự kiểm tra

1. `@ServiceConnection` trong Spring Boot 3.1+ giải quyết vấn đề gì khi viết test với Testcontainers?
2. Tại sao không nên dùng H2 in-memory để test cho hệ thống Chat-Well?
3. Sự khác nhau giữa `ddl-auto: update` và `ddl-auto: validate` là gì? Tại sao dự án chọn `validate`?
4. `ProblemDetail` (RFC 7807) gồm những trường chuẩn nào?
5. Tại sao trong `GlobalExceptionHandler`, handler cho `Exception.class` không nên trả `ex.getMessage()` trực tiếp về cho client?
6. Vì sao không nên dùng tag `:latest` trong `docker-compose.yml`?
7. Vai trò của `mvnw` và `mvnw.cmd` trong dự án Java là gì?
8. Trong `GlobalExceptionHandler.handleMethodArgumentNotValid`, tại sao lại dùng `putIfAbsent` khi gom lỗi field?

---

## Đáp án

1. Tự động đọc host, port ngẫu nhiên, username, password từ container Testcontainers và nạp vào Spring `Environment` (thay cho `@DynamicPropertySource` thủ công).
2. Vì H2 không tương thích cú pháp/tính năng PostgreSQL như `unaccent`, `tsvector`/`GIN`, `FOR UPDATE SKIP LOCKED`, partial unique index và trigger PL/pgSQL.
3. `update` tự sửa schema theo entity (dễ làm hỏng hoặc lệch migration); `validate` chỉ kiểm tra entity khớp với schema hiện có (do Flyway tạo ra), sai sẽ fail ngay lúc khởi động.
4. `type`, `title`, `status`, `detail`, `instance` (và có thể mở rộng thêm custom properties như `code`, `errors`).
5. Vì `ex.getMessage()` của lỗi hệ thống có thể chứa thông tin nhạy cảm (JDBC URL, tên bảng, cấu trúc nội bộ, token...).
6. Vì `:latest` trỏ tới bản mới nhất tại thời điểm pull, khiến môi trường giữa các máy hoặc giữa hôm nay và tháng sau không tái lập được (non-reproducible).
7. Maven Wrapper giúp mọi máy dev và CI chạy đúng cùng một phiên bản Maven (đã ghim trong `maven-wrapper.properties`) mà không cần cài Maven trước.
8. Để nếu một field vi phạm nhiều annotation validation cùng lúc, chỉ giữ thông báo lỗi đầu tiên thay vì ghi đè hoặc ném `IllegalStateException` như `Collectors.toMap` mặc định.
