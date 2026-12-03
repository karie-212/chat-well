CREATE TABLE reactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    emoji text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_reactions_message_user_emoji UNIQUE (message_id, user_id, emoji),
    CONSTRAINT ck_reactions_emoji_length CHECK (char_length(emoji) BETWEEN 1 AND 32 AND btrim(emoji) <> '')
);

CREATE TABLE mentions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    mentioned_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT uq_mentions_message_user UNIQUE (message_id, mentioned_user_id)
);

CREATE INDEX idx_mentions_mentioned_user_message ON mentions (mentioned_user_id, message_id);

CREATE TABLE pins (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id uuid NOT NULL REFERENCES channels (id) ON DELETE RESTRICT,
    message_id uuid NOT NULL,
    pinned_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_pins_channel_message UNIQUE (channel_id, message_id),
    CONSTRAINT fk_pins_same_channel_message FOREIGN KEY (channel_id, message_id)
        REFERENCES messages (channel_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_pins_channel_created_at ON pins (channel_id, created_at DESC);

CREATE TABLE bookmarks (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, message_id)
);

CREATE INDEX idx_bookmarks_user_created_at ON bookmarks (user_id, created_at DESC);
CREATE INDEX idx_bookmarks_message_id ON bookmarks (message_id);
