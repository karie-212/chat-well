ALTER TABLE channels
    ADD COLUMN category text,
    ADD COLUMN topic text,
    ADD COLUMN slowmode_seconds integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT ck_channels_category_length CHECK (category IS NULL OR char_length(category) BETWEEN 1 AND 50),
    ADD CONSTRAINT ck_channels_topic_length CHECK (topic IS NULL OR char_length(topic) <= 200),
    ADD CONSTRAINT ck_channels_slowmode_range CHECK (slowmode_seconds >= 0 AND slowmode_seconds <= 21600),
    ADD CONSTRAINT ck_channels_dm_no_ux_settings CHECK (
        kind <> 'DM' OR (category IS NULL AND topic IS NULL AND slowmode_seconds = 0)
    );

ALTER TABLE channel_members
    ADD COLUMN notification_level text NOT NULL DEFAULT 'ALL',
    ADD CONSTRAINT ck_channel_members_notification_level CHECK (
        notification_level IN ('ALL', 'MENTIONS_ONLY', 'NONE')
    );

UPDATE channel_members
SET notification_level = 'NONE'
WHERE muted = true;
