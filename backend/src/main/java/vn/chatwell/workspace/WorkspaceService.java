package vn.chatwell.workspace;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.WorkspaceDtos.CreateInviteRequest;
import vn.chatwell.workspace.WorkspaceDtos.CreateWorkspaceRequest;
import vn.chatwell.workspace.WorkspaceDtos.CreatedInviteResponse;
import vn.chatwell.workspace.WorkspaceDtos.InviteSummary;
import vn.chatwell.workspace.WorkspaceDtos.MemberSummary;
import vn.chatwell.workspace.WorkspaceDtos.WorkspaceSummary;

@Service
public class WorkspaceService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository memberRepository;
    private final InviteRepository inviteRepository;

    public WorkspaceService(
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository memberRepository,
            InviteRepository inviteRepository
    ) {
        this.workspaceRepository = workspaceRepository;
        this.memberRepository = memberRepository;
        this.inviteRepository = inviteRepository;
    }

    @Transactional
    public WorkspaceSummary createWorkspace(UUID ownerId, CreateWorkspaceRequest request) {
        String slug = request.slug().trim().toLowerCase(Locale.ROOT);
        String name = request.name().trim();

        if (workspaceRepository.existsBySlugAndDeletedAtIsNull(slug)) {
            throw new DomainException(HttpStatus.CONFLICT, "WORKSPACE_SLUG_TAKEN", "Slug workspace đã tồn tại");
        }

        Workspace workspace;
        try {
            workspace = workspaceRepository.saveAndFlush(new Workspace(slug, name, ownerId));
        } catch (DataIntegrityViolationException ex) {
            throw new DomainException(HttpStatus.CONFLICT, "WORKSPACE_SLUG_TAKEN", "Slug workspace đã tồn tại");
        }

        memberRepository.save(new WorkspaceMember(workspace.getId(), ownerId, WorkspaceRole.OWNER));

        return new WorkspaceSummary(
                workspace.getId(),
                workspace.getSlug(),
                workspace.getName(),
                WorkspaceRole.OWNER,
                workspace.getCreatedAt()
        );
    }

    @Transactional(readOnly = true)
    public List<WorkspaceSummary> listMyWorkspaces(UUID userId) {
        return workspaceRepository.findActiveWorkspacesByUserId(userId);
    }

    @Transactional(readOnly = true)
    public List<MemberSummary> listMembers(UUID actorId, UUID workspaceId) {
        requireActiveWorkspace(workspaceId);
        requireMember(workspaceId, actorId);
        return memberRepository.findMembersByWorkspaceId(workspaceId);
    }

    @Transactional
    public MemberSummary updateMemberRole(
            UUID actorId,
            UUID workspaceId,
            UUID targetUserId,
            WorkspaceRole newRole
    ) {
        requireActiveWorkspace(workspaceId);
        WorkspaceMember actor = requireMember(workspaceId, actorId);
        if (actor.getRole() != WorkspaceRole.OWNER) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Chỉ chủ sở hữu mới được đổi vai trò");
        }
        if (newRole == WorkspaceRole.OWNER) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_ROLE", "Không thể gán vai trò OWNER tại đây");
        }
        if (actorId.equals(targetUserId)) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "CANNOT_DEMOTE_SELF", "Không thể tự hạ vai trò OWNER");
        }

        WorkspaceMember target = memberRepository.findById(new WorkspaceMemberId(workspaceId, targetUserId))
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND", "Không tìm thấy thành viên"));
        target.setRole(newRole);
        memberRepository.save(target);

        return memberRepository.findMembersByWorkspaceId(workspaceId).stream()
                .filter(m -> m.userId().equals(targetUserId))
                .findFirst()
                .orElseThrow();
    }

    @Transactional
    public void softDeleteWorkspace(UUID actorId, UUID workspaceId) {
        Workspace workspace = requireActiveWorkspace(workspaceId);
        WorkspaceMember actor = requireMember(workspaceId, actorId);
        if (actor.getRole() != WorkspaceRole.OWNER) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Chỉ chủ sở hữu mới được xóa workspace");
        }
        workspace.markDeleted(Instant.now());
        workspaceRepository.save(workspace);
    }

    @Transactional
    public CreatedInviteResponse createInvite(UUID actorId, UUID workspaceId, CreateInviteRequest request) {
        requireActiveWorkspace(workspaceId);
        WorkspaceMember actor = requireMember(workspaceId, actorId);
        if (!actor.getRole().canManageInvites()) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Bạn không có quyền tạo lời mời");
        }
        if (request.role() == WorkspaceRole.OWNER) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_INVITE_ROLE", "Lời mời không được cấp vai trò OWNER");
        }

        String rawToken = generateToken();
        Instant expiresAt = Instant.now().plus(Duration.ofHours(request.expiresInHours()));
        Invite invite = inviteRepository.save(new Invite(
                workspaceId,
                actorId,
                request.role(),
                hashToken(rawToken),
                expiresAt,
                request.maxUses()
        ));

        return new CreatedInviteResponse(
                invite.getId(),
                rawToken,
                invite.getRole(),
                invite.getMaxUses(),
                invite.getExpiresAt()
        );
    }

    @Transactional(readOnly = true)
    public List<InviteSummary> listInvites(UUID actorId, UUID workspaceId) {
        requireActiveWorkspace(workspaceId);
        WorkspaceMember actor = requireMember(workspaceId, actorId);
        if (!actor.getRole().canManageInvites()) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Bạn không có quyền xem lời mời");
        }
        return inviteRepository.findByWorkspaceIdAndRevokedAtIsNullOrderByCreatedAtDesc(workspaceId)
                .stream()
                .map(InviteSummary::from)
                .toList();
    }

    @Transactional
    public void revokeInvite(UUID actorId, UUID workspaceId, UUID inviteId) {
        requireActiveWorkspace(workspaceId);
        WorkspaceMember actor = requireMember(workspaceId, actorId);
        if (!actor.getRole().canManageInvites()) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Bạn không có quyền thu hồi lời mời");
        }
        Invite invite = inviteRepository.findById(inviteId)
                .filter(i -> i.getWorkspaceId().equals(workspaceId))
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Không tìm thấy lời mời"));
        if (invite.getRevokedAt() == null) {
            invite.revoke(Instant.now());
            inviteRepository.save(invite);
        }
    }

    @Transactional
    public WorkspaceSummary acceptInvite(UUID userId, String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            throw new DomainException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Lời mời không hợp lệ");
        }

        Invite invite = inviteRepository.findByTokenHash(hashToken(rawToken.trim()))
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Lời mời không tồn tại"));

        Workspace workspace = workspaceRepository.findByIdAndDeletedAtIsNull(invite.getWorkspaceId())
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "WORKSPACE_NOT_FOUND", "Workspace không còn tồn tại"));

        Optional<WorkspaceMember> existingMember = memberRepository.findById(
                new WorkspaceMemberId(workspace.getId(), userId));
        if (existingMember.isPresent()) {
            return new WorkspaceSummary(
                    workspace.getId(),
                    workspace.getSlug(),
                    workspace.getName(),
                    existingMember.get().getRole(),
                    workspace.getCreatedAt()
            );
        }

        Instant now = Instant.now();
        int updated = inviteRepository.consumeUse(invite.getId(), now);
        if (updated == 0) {
            throw new DomainException(
                    HttpStatus.CONFLICT,
                    "INVITE_UNAVAILABLE",
                    "Lời mời đã hết lượt sử dụng, hết hạn hoặc bị thu hồi"
            );
        }

        memberRepository.saveAndFlush(new WorkspaceMember(workspace.getId(), userId, invite.getRole()));

        return new WorkspaceSummary(
                workspace.getId(),
                workspace.getSlug(),
                workspace.getName(),
                invite.getRole(),
                workspace.getCreatedAt()
        );
    }

    private Workspace requireActiveWorkspace(UUID workspaceId) {
        return workspaceRepository.findByIdAndDeletedAtIsNull(workspaceId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "WORKSPACE_NOT_FOUND", "Không tìm thấy workspace"));
    }

    private WorkspaceMember requireMember(UUID workspaceId, UUID userId) {
        return memberRepository.findById(new WorkspaceMemberId(workspaceId, userId))
                .orElseThrow(() -> new DomainException(HttpStatus.FORBIDDEN, "NOT_WORKSPACE_MEMBER", "Bạn không thuộc workspace này"));
    }

    private static String generateToken() {
        byte[] bytes = new byte[24];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String hashToken(String rawToken) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
