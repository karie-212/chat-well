package vn.chatwell.workspace;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.workspace.WorkspaceDtos.CreateInviteRequest;
import vn.chatwell.workspace.WorkspaceDtos.CreateWorkspaceRequest;
import vn.chatwell.workspace.WorkspaceDtos.CreatedInviteResponse;
import vn.chatwell.workspace.WorkspaceDtos.InviteSummary;
import vn.chatwell.workspace.WorkspaceDtos.MemberSummary;
import vn.chatwell.workspace.WorkspaceDtos.UpdateMemberRoleRequest;
import vn.chatwell.workspace.WorkspaceDtos.WorkspaceSummary;

@RestController
@RequestMapping("/api")
public class WorkspaceController {

    private final WorkspaceService workspaceService;

    public WorkspaceController(WorkspaceService workspaceService) {
        this.workspaceService = workspaceService;
    }

    @PostMapping("/workspaces")
    @ResponseStatus(HttpStatus.CREATED)
    public WorkspaceSummary createWorkspace(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateWorkspaceRequest request
    ) {
        return workspaceService.createWorkspace(UUID.fromString(jwt.getSubject()), request);
    }

    @GetMapping("/workspaces")
    public List<WorkspaceSummary> listMyWorkspaces(@AuthenticationPrincipal Jwt jwt) {
        return workspaceService.listMyWorkspaces(UUID.fromString(jwt.getSubject()));
    }

    @GetMapping("/workspaces/{workspaceId}/members")
    public List<MemberSummary> listMembers(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId
    ) {
        return workspaceService.listMembers(UUID.fromString(jwt.getSubject()), workspaceId);
    }

    @PatchMapping("/workspaces/{workspaceId}/members/{userId}")
    public MemberSummary updateMemberRole(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId,
            @PathVariable UUID userId,
            @Valid @RequestBody UpdateMemberRoleRequest request
    ) {
        return workspaceService.updateMemberRole(
                UUID.fromString(jwt.getSubject()), workspaceId, userId, request.role());
    }

    @DeleteMapping("/workspaces/{workspaceId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteWorkspace(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId
    ) {
        workspaceService.softDeleteWorkspace(UUID.fromString(jwt.getSubject()), workspaceId);
    }

    @PostMapping("/workspaces/{workspaceId}/invites")
    @ResponseStatus(HttpStatus.CREATED)
    public CreatedInviteResponse createInvite(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId,
            @Valid @RequestBody CreateInviteRequest request
    ) {
        return workspaceService.createInvite(UUID.fromString(jwt.getSubject()), workspaceId, request);
    }

    @GetMapping("/workspaces/{workspaceId}/invites")
    public List<InviteSummary> listInvites(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId
    ) {
        return workspaceService.listInvites(UUID.fromString(jwt.getSubject()), workspaceId);
    }

    @DeleteMapping("/workspaces/{workspaceId}/invites/{inviteId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeInvite(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId,
            @PathVariable UUID inviteId
    ) {
        workspaceService.revokeInvite(UUID.fromString(jwt.getSubject()), workspaceId, inviteId);
    }

    @PostMapping("/invites/{token}/accept")
    public WorkspaceSummary acceptInvite(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String token
    ) {
        return workspaceService.acceptInvite(UUID.fromString(jwt.getSubject()), token);
    }
}
