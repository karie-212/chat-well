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
class InteractionSchemaTest {

    @Autowired
    private JdbcTemplate jdbc;

    private UUID aliceId;
    private UUID bobId;
    private UUID channelA;
    private UUID channelB;
    private UUID msgA;

    @BeforeEach
    void setUp() {
        cleanUp();
        aliceId = jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hashed-pw', ?) RETURNING id",
                UUID.class, "alice-int@example.com", "Alice"
        );
        bobId = jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hashed-pw', ?) RETURNING id",
                UUID.class, "bob-int@example.com", "Bob"
        );
        UUID wsId = jdbc.queryForObject(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?) RETURNING id",
                UUID.class, "int-ws", "Int WS", aliceId
        );
        jdbc.update("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'OWNER')", wsId, aliceId);
        jdbc.update("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'MEMBER')", wsId, bobId);
        channelA = jdbc.queryForObject(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'ch-a', ?) RETURNING id",
                UUID.class, wsId, aliceId
        );
        channelB = jdbc.queryForObject(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'ch-b', ?) RETURNING id",
                UUID.class, wsId, aliceId
        );
        msgA = jdbc.queryForObject(
                "INSERT INTO messages (channel_id, seq, sender_id, body, client_msg_id) VALUES (?, 1, ?, 'Root', 'c1') RETURNING id",
                UUID.class, channelA, aliceId
        );
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM bookmarks");
        jdbc.update("DELETE FROM pins");
        jdbc.update("DELETE FROM mentions");
        jdbc.update("DELETE FROM reactions");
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
    void enforcesReactionMentionPinAndBookmarkConstraints() {
        // Reactions: valid insert succeeds
        jdbc.update("INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", msgA, aliceId, "👍");
        jdbc.update("INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", msgA, aliceId, "🔥");

        // Duplicate (message_id, user_id, emoji) rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", msgA, aliceId, "👍"
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Blank or >32 char emoji rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", msgA, bobId, "   "
        )).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", msgA, bobId, "x".repeat(33)
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Mentions: unique (message_id, mentioned_user_id)
        jdbc.update("INSERT INTO mentions (message_id, mentioned_user_id) VALUES (?, ?)", msgA, bobId);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO mentions (message_id, mentioned_user_id) VALUES (?, ?)", msgA, bobId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Pins: cross-channel pin rejected by composite FK (channel_id, message_id)
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO pins (channel_id, message_id, pinned_by) VALUES (?, ?, ?)", channelB, msgA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Pins: same-channel pin succeeds, duplicate rejected
        jdbc.update("INSERT INTO pins (channel_id, message_id, pinned_by) VALUES (?, ?, ?)", channelA, msgA, aliceId);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO pins (channel_id, message_id, pinned_by) VALUES (?, ?, ?)", channelA, msgA, bobId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Bookmarks: PK (user_id, message_id) rejects duplicate
        jdbc.update("INSERT INTO bookmarks (user_id, message_id) VALUES (?, ?)", bobId, msgA);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO bookmarks (user_id, message_id) VALUES (?, ?)", bobId, msgA
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void enforcesCascadeOnMessageDeleteAndRestrictOnUserDelete() {
        jdbc.update("INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", msgA, bobId, "🎉");
        jdbc.update("INSERT INTO mentions (message_id, mentioned_user_id) VALUES (?, ?)", msgA, bobId);
        jdbc.update("INSERT INTO pins (channel_id, message_id, pinned_by) VALUES (?, ?, ?)", channelA, msgA, bobId);
        jdbc.update("INSERT INTO bookmarks (user_id, message_id) VALUES (?, ?)", bobId, msgA);

        // Deleting referenced user must be blocked by ON DELETE RESTRICT
        assertThatThrownBy(() -> jdbc.update("DELETE FROM users WHERE id = ?", bobId))
                .isInstanceOf(DataIntegrityViolationException.class);

        // Deleting message cascades to reactions, mentions, pins, and bookmarks
        jdbc.update("DELETE FROM messages WHERE id = ?", msgA);

        assertThat(jdbc.queryForObject("SELECT count(*) FROM reactions", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM mentions", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM pins", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM bookmarks", Integer.class)).isZero();
    }
}
