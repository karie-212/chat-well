package vn.chatwell.workspace;

public enum WorkspaceRole {
    OWNER,
    ADMIN,
    MEMBER;

    public boolean canManageInvites() {
        return this == OWNER || this == ADMIN;
    }
}
