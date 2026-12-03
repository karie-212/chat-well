package vn.chatwell.workspace;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.chatwell.workspace.WorkspaceDtos.WorkspaceSummary;

public interface WorkspaceRepository extends JpaRepository<Workspace, UUID> {

    Optional<Workspace> findByIdAndDeletedAtIsNull(UUID id);

    boolean existsBySlugAndDeletedAtIsNull(String slug);

    @Query("""
            SELECT new vn.chatwell.workspace.WorkspaceDtos$WorkspaceSummary(
                w.id, w.slug, w.name, m.role, w.createdAt
            )
            FROM Workspace w
            JOIN WorkspaceMember m ON m.id.workspaceId = w.id
            WHERE m.id.userId = :userId AND w.deletedAt IS NULL
            ORDER BY w.createdAt ASC
            """)
    List<WorkspaceSummary> findActiveWorkspacesByUserId(@Param("userId") UUID userId);
}
