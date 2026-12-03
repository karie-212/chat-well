package vn.chatwell.channel;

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
class ChannelSchemaTest {

    @Autowired
    private JdbcTemplate jdbc;

    private UUID aliceId;
    private UUID bobId;
    private UUID wsA;
    private UUID wsB;

    @BeforeEach
    void setUp() {
        cleanUp();
        aliceId = insertUser("alice@example.com", "Alice");
        bobId = insertUser("bob@example.com", "Bob");
        wsA = insertWorkspace("ws-a", "Workspace A", aliceId);
        wsB = insertWorkspace("ws-b", "Workspace B", bobId);
        jdbc.update("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'OWNER')", wsA, aliceId);
        jdbc.update("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'OWNER')", wsB, bobId);
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM channel_members");
        jdbc.update("DELETE FROM channels");
        jdbc.update("DELETE FROM invites");
        jdbc.update("DELETE FROM workspace_members");
        jdbc.update("DELETE FROM workspaces");
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
    }

    @Test
    void rejectsDuplicateChannelNameIgnoringCaseAndInvalidDmShape() {
        jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'General', ?)",
                wsA, aliceId
        );

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PRIVATE', 'general', ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // DM with non-null name must be rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, dm_key, created_by) VALUES (?, 'DM', 'bad-name', 'a:b', ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // DM without dm_key must be rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, dm_key, created_by) VALUES (?, 'DM', NULL, NULL, ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // PUBLIC with dm_key must be rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, dm_key, created_by) VALUES (?, 'PUBLIC', 'random', 'a:b', ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void compositeForeignKeyBlocksCrossWorkspaceChannelMembership() {
        UUID channelInWsA = jdbc.queryForObject(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'general', ?) RETURNING id",
                UUID.class,
                wsA, aliceId
        );

        // Bob is ONLY a member of wsB, not wsA -> composite FK (workspace_id, user_id) rejects
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channel_members (channel_id, user_id, workspace_id) VALUES (?, ?, ?)",
                channelInWsA, bobId, wsA
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Using wsB as workspace_id -> composite FK (workspace_id, channel_id) rejects
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channel_members (channel_id, user_id, workspace_id) VALUES (?, ?, ?)",
                channelInWsA, bobId, wsB
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void enforcesV5UxEnhancementConstraints() {
        // Empty category rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, category, created_by) VALUES (?, 'PUBLIC', 'c1', '', ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // Negative or oversized slowmode rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, slowmode_seconds, created_by) VALUES (?, 'PUBLIC', 'c2', -1, ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, name, slowmode_seconds, created_by) VALUES (?, 'PUBLIC', 'c3', 30000, ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        // DM cannot have category or slowmode
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channels (workspace_id, kind, dm_key, category, created_by) VALUES (?, 'DM', 'a:b', 'Team', ?)",
                wsA, aliceId
        )).isInstanceOf(DataIntegrityViolationException.class);

        UUID channelId = jdbc.queryForObject(
                "INSERT INTO channels (workspace_id, kind, name, created_by) VALUES (?, 'PUBLIC', 'valid', ?) RETURNING id",
                UUID.class,
                wsA, aliceId
        );

        // Invalid notification_level rejected
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO channel_members (channel_id, user_id, workspace_id, notification_level) VALUES (?, ?, ?, 'LOUD')",
                channelId, aliceId, wsA
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    private UUID insertUser(String email, String displayName) {
        return jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hashed-pw', ?) RETURNING id",
                UUID.class,
                email, displayName
        );
    }

    private UUID insertWorkspace(String slug, String name, UUID ownerId) {
        return jdbc.queryForObject(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?) RETURNING id",
                UUID.class,
                slug, name, ownerId
        );
    }
}
