CREATE TABLE channels (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE RESTRICT,
    kind text NOT NULL,
    name text,
    dm_key text,
    last_seq bigint NOT NULL DEFAULT 0,
    created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz,
    CONSTRAINT uq_channels_workspace_id_id UNIQUE (workspace_id, id),
    CONSTRAINT ck_channels_kind CHECK (kind IN ('PUBLIC', 'PRIVATE', 'DM')),
    CONSTRAINT ck_channels_dm_name CHECK ((kind = 'DM') = (name IS NULL)),
    CONSTRAINT ck_channels_dm_key CHECK ((kind = 'DM') = (dm_key IS NOT NULL)),
    CONSTRAINT ck_channels_name_length CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 80),
    CONSTRAINT ck_channels_last_seq_non_negative CHECK (last_seq >= 0)
);

CREATE UNIQUE INDEX uq_channels_workspace_name ON channels (workspace_id, lower(name)) WHERE kind <> 'DM';
CREATE UNIQUE INDEX uq_channels_workspace_dm_key ON channels (workspace_id, dm_key) WHERE kind = 'DM';

CREATE TABLE channel_members (
    channel_id uuid NOT NULL,
    user_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    last_read_seq bigint NOT NULL DEFAULT 0,
    muted boolean NOT NULL DEFAULT false,
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (channel_id, user_id),
    CONSTRAINT fk_channel_members_channel FOREIGN KEY (workspace_id, channel_id)
        REFERENCES channels (workspace_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_channel_members_workspace_member FOREIGN KEY (workspace_id, user_id)
        REFERENCES workspace_members (workspace_id, user_id) ON DELETE RESTRICT,
    CONSTRAINT ck_channel_members_last_read_seq CHECK (last_read_seq >= 0)
);

CREATE INDEX idx_channel_members_user_id ON channel_members (user_id);
CREATE INDEX idx_channel_members_workspace_user ON channel_members (workspace_id, user_id);
