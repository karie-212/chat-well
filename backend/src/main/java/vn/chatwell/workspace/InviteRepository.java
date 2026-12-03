package vn.chatwell.workspace;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InviteRepository extends JpaRepository<Invite, UUID> {

    Optional<Invite> findByTokenHash(String tokenHash);

    List<Invite> findByWorkspaceIdAndRevokedAtIsNullOrderByCreatedAtDesc(UUID workspaceId);

    @Modifying
    @Query("""
            UPDATE Invite i
            SET i.usedCount = i.usedCount + 1
            WHERE i.id = :inviteId
              AND i.usedCount < i.maxUses
              AND i.expiresAt > :now
              AND i.revokedAt IS NULL
            """)
    int consumeUse(@Param("inviteId") UUID inviteId, @Param("now") Instant now);
}
