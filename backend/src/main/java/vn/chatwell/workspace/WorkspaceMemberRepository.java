package vn.chatwell.workspace;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.chatwell.workspace.WorkspaceDtos.MemberSummary;

public interface WorkspaceMemberRepository extends JpaRepository<WorkspaceMember, WorkspaceMemberId> {

    @Query("""
            SELECT new vn.chatwell.workspace.WorkspaceDtos$MemberSummary(
                u.id, u.email, u.displayName, m.role, m.joinedAt
            )
            FROM WorkspaceMember m
            JOIN vn.chatwell.identity.User u ON u.id = m.id.userId
            WHERE m.id.workspaceId = :workspaceId AND u.deletedAt IS NULL
            ORDER BY m.joinedAt ASC
            """)
    List<MemberSummary> findMembersByWorkspaceId(@Param("workspaceId") UUID workspaceId);
}
