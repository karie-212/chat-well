package vn.chatwell.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import vn.chatwell.TestcontainersConfiguration;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class IdentitySchemaTest {

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void cleanUp() {
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
    }

    @Test
    void rejectsDuplicateEmailIgnoringCase() {
        jdbc.update(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?)",
                "Alice@Example.com",
                "hashed-pw",
                "Alice"
        );

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?)",
                "alice@example.com",
                "hashed-pw",
                "Alice 2"
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void requiresPasswordHashUnlessBot() {
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO users (email, password_hash, display_name, system_role) VALUES (?, NULL, ?, 'USER')",
                "user@example.com",
                "Normal User"
        )).isInstanceOf(DataIntegrityViolationException.class);

        int inserted = jdbc.update(
                "INSERT INTO users (email, password_hash, display_name, system_role) VALUES (?, NULL, ?, 'BOT')",
                "bot@example.com",
                "Webhook Bot"
        );
        assertThat(inserted).isEqualTo(1);
    }

    @Test
    void enforcesDisplayNameLength() {
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?)",
                "empty@example.com",
                "hashed-pw",
                ""
        )).isInstanceOf(DataIntegrityViolationException.class);

        String tooLong = "a".repeat(51);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?)",
                "long@example.com",
                "hashed-pw",
                tooLong
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void restrictsDeletingUserWithRefreshToken() {
        UUID userId = jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?) RETURNING id",
                UUID.class,
                "bob@example.com",
                "hashed-pw",
                "Bob"
        );

        jdbc.update(
                "INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at) VALUES (?, ?, ?, now() + interval '7 days')",
                userId,
                "hash-123",
                UUID.randomUUID()
        );

        assertThatThrownBy(() -> jdbc.update("DELETE FROM users WHERE id = ?", userId))
                .isInstanceOf(DataIntegrityViolationException.class);
    }
}
