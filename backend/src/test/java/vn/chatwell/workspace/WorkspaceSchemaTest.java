package vn.chatwell.workspace;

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
class WorkspaceSchemaTest {

    @Autowired
    private JdbcTemplate jdbc;

    private UUID ownerId;

    @BeforeEach
    void setUp() {
        cleanUp();
        ownerId = jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?) RETURNING id",
                UUID.class,
                "owner@example.com",
                "hashed-pw",
                "Owner"
        );
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM invites");
        jdbc.update("DELETE FROM workspace_members");
        jdbc.update("DELETE FROM workspaces");
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
    }

    @Test
    void rejectsDuplicateActiveSlugButAllowsReuseAfterSoftDelete() {
        UUID firstId = jdbc.queryForObject(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?) RETURNING id",
                UUID.class,
                "acme-team",
                "Acme Team",
                ownerId
        );

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?)",
                "acme-team",
                "Acme Clone",
                ownerId
        )).isInstanceOf(DataIntegrityViolationException.class);

        jdbc.update("UPDATE workspaces SET deleted_at = now() WHERE id = ?", firstId);

        int reinserted = jdbc.update(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?)",
                "acme-team",
                "Acme Reborn",
                ownerId
        );
        assertThat(reinserted).isEqualTo(1);
    }

    @Test
    void inviteRejectsOwnerRoleAndInvalidUseCounts() {
        UUID workspaceId = jdbc.queryForObject(
                "INSERT INTO workspaces (slug, name, owner_id) VALUES (?, ?, ?) RETURNING id",
                UUID.class,
                "chatwell-hq",
                "Chat-Well HQ",
                ownerId
        );

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO invites (workspace_id, created_by, role, token_hash, expires_at, max_uses) VALUES (?, ?, 'OWNER', ?, now() + interval '1 day', 1)",
                workspaceId,
                ownerId,
                "hash-owner"
        )).isInstanceOf(DataIntegrityViolationException.class);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO invites (workspace_id, created_by, role, token_hash, expires_at, max_uses) VALUES (?, ?, 'MEMBER', ?, now() + interval '1 day', 0)",
                workspaceId,
                ownerId,
                "hash-zero"
        )).isInstanceOf(DataIntegrityViolationException.class);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO invites (workspace_id, created_by, role, token_hash, expires_at, max_uses, used_count) VALUES (?, ?, 'MEMBER', ?, now() + interval '1 day', 2, 3)",
                workspaceId,
                ownerId,
                "hash-overflow"
        )).isInstanceOf(DataIntegrityViolationException.class);
    }
}
