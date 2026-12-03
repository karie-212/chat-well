CREATE OR REPLACE FUNCTION immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
AS $$
    SELECT public.unaccent('public.unaccent'::regdictionary, $1)
$$;

CREATE TABLE messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id uuid NOT NULL REFERENCES channels (id) ON DELETE RESTRICT,
    seq bigint NOT NULL,
    sender_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    body text NOT NULL,
    parent_id uuid,
    client_msg_id text NOT NULL,
    edited_at timestamptz,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    search_vector tsvector,
    CONSTRAINT uq_messages_channel_id_id UNIQUE (channel_id, id),
    CONSTRAINT uq_messages_channel_seq UNIQUE (channel_id, seq),
    CONSTRAINT uq_messages_idempotency UNIQUE (channel_id, sender_id, client_msg_id),
    CONSTRAINT fk_messages_parent_same_channel FOREIGN KEY (channel_id, parent_id)
        REFERENCES messages (channel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_messages_seq_positive CHECK (seq >= 1),
    CONSTRAINT ck_messages_body_length CHECK (char_length(body) <= 4000),
    CONSTRAINT ck_messages_client_msg_id_length CHECK (char_length(client_msg_id) BETWEEN 1 AND 128),
    CONSTRAINT ck_messages_no_self_parent CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX idx_messages_search_vector ON messages USING GIN (search_vector);
CREATE INDEX idx_messages_parent_id ON messages (parent_id) WHERE parent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION messages_sync_search_vector()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL THEN
        NEW.body := '';
        NEW.search_vector := NULL;
    ELSE
        NEW.search_vector := to_tsvector('simple', immutable_unaccent(NEW.body));
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_messages_sync_search_vector
BEFORE INSERT OR UPDATE OF body, deleted_at ON messages
FOR EACH ROW
EXECUTE FUNCTION messages_sync_search_vector();
