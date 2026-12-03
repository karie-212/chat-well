package vn.chatwell.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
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
class MessageSchemaTest {

    @Autowired
    private JdbcTemplate jdbc;

    private UUID aliceId;
    private UUID channelA;
    private UUID channelB;

    @BeforeEach
    void setUp() {
        cleanUp();
        aliceId = jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hashed-pw', ?) RETURNING id",
                UUID.class, "alice-msg@example.com", "Alice"
        );
        UUID wsId = jdbc.queryForObject(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?) RETURNING id",
                UUID.class, "msg-ws", "Msg WS", aliceId
        );
        jdbc.update("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'OWNER')", wsId, aliceId);
        channelA = jdbc.queryForObject(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'ch-a', ?) RETURNING id",
                UUID.class, wsId, aliceId
        );
        channelB = jdbc.queryForObject(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'ch-b', ?) RETURNING id",
                UUID.class, wsId, aliceId
        );
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM messages");
        jdbc.update("DELETE FROM channel_members");
        jdbc.update("DELETE FROM channels");
        jdbc.update("DELETE FROM invites");
        jdbc.update("DELETE FROM workspace_members");
        jdbc.update("DELETE FROM workspaces");
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
    }

    @Test
    void enforcesSeqIdempotencyAndSameChannelParent() {
        // seq < 1 rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 0, ?, 'hi', 'c0')",
                channelA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        UUID msg1 = jdbc.queryForObject(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 1, ?, 'Hello', 'c1') RETURNING id",
                UUID.class, channelA, aliceId
        );

        // Duplicate (channel_id, seq) rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 1, ?, 'Dup seq', 'c2')",
                channelA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Duplicate (channel_id, sender_id, client_msg_id) rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 2, ?, 'Dup client id', 'c1')",
                channelA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Cross-channel parent_id rejected by composite FK (channel_id, parent_id)
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO messages (channel_id, seq, sender_id, body, parent_id, client_msg_id) VALUES (?, 1, ?, 'Cross reply', ?, 'c3')",
                channelB, aliceId, msg1
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Body > 4000 chars rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 2, ?, ?, 'c4')",
                channelA, aliceId, "x".repeat(4001)
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void triggerMaintainsVietnameseSearchVectorAndClearsOnSoftDelete() {
        UUID msgId = jdbc.queryForObject(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 1, ?, ?, 'c-vn') RETURNING id",
                UUID.class, channelA, aliceId, "Thông báo triển khai hệ thống mới"
        );

        Boolean matchesUnaccent = jdbc.queryForObject(
                "SELECT search_vector @@ plainto_tsquery('simple', immutable_unaccent('thong bao trien khai')) FROM messages WHERE id = ?",
                Boolean.class, msgId
        );
        assertThat(matchesUnaccent).isTrue();

        // Soft delete must wipe body and search_vector while preserving seq
        jdbc.update("UPDATE messages SET deleted_at = now() WHERE id = ?", msgId);

        String bodyAfterDelete = jdbc.queryForObject("SELECT body FROM messages WHERE id = ?", String.class, msgId);
        String vectorAfterDelete = jdbc.queryForObject("SELECT search_vector::text FROM messages WHERE id = ?", String.class, msgId);
        Long seqAfterDelete = jdbc.queryForObject("SELECT seq FROM messages WHERE id = ?", Long.class, msgId);

        assertThat(bodyAfterDelete).isEmpty();
        assertThat(vectorAfterDelete).isNull();
        assertThat(seqAfterDelete).isEqualTo(1L);
    }
}
