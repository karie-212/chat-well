package vn.chatwell.messaging;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.channel.Channel;
import vn.chatwell.channel.ChannelAccessGuard;
import vn.chatwell.channel.ChannelKind;
import vn.chatwell.channel.ChannelMember;
import vn.chatwell.channel.ChannelMemberRepository;
import vn.chatwell.channel.ChannelRepository;
import vn.chatwell.identity.User;
import vn.chatwell.identity.UserRepository;
import vn.chatwell.messaging.InteractionDtos.BookmarkResponse;
import vn.chatwell.messaging.InteractionDtos.MentionItemResponse;
import vn.chatwell.messaging.InteractionDtos.PinResponse;
import vn.chatwell.messaging.InteractionDtos.ThreadResponse;
import vn.chatwell.messaging.MessageDtos.MessageResponse;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.Workspace;
import vn.chatwell.workspace.WorkspaceRepository;

@Service
public class InteractionService {

    public record PinResult(PinResponse pin, boolean created) {
    }

    public record BookmarkResult(MessageResponse message, boolean created) {
    }

    private final ChannelAccessGuard channelAccessGuard;
    private final ChannelRepository channelRepository;
    private final ChannelMemberRepository channelMemberRepository;
    private final WorkspaceRepository workspaceRepository;
    private final MessageRepository messageRepository;
    private final ReactionRepository reactionRepository;
    private final MentionRepository mentionRepository;
    private final PinRepository pinRepository;
    private final BookmarkRepository bookmarkRepository;
    private final UserRepository userRepository;
    private final MessageEnricher messageEnricher;
    private final ApplicationEventPublisher eventPublisher;

    public InteractionService(
            ChannelAccessGuard channelAccessGuard,
            ChannelRepository channelRepository,
            ChannelMemberRepository channelMemberRepository,
            WorkspaceRepository workspaceRepository,
            MessageRepository messageRepository,
            ReactionRepository reactionRepository,
            MentionRepository mentionRepository,
            PinRepository pinRepository,
            BookmarkRepository bookmarkRepository,
            UserRepository userRepository,
            MessageEnricher messageEnricher,
            ApplicationEventPublisher eventPublisher
    ) {
        this.channelAccessGuard = channelAccessGuard;
        this.channelRepository = channelRepository;
        this.channelMemberRepository = channelMemberRepository;
        this.workspaceRepository = workspaceRepository;
        this.messageRepository = messageRepository;
        this.reactionRepository = reactionRepository;
        this.mentionRepository = mentionRepository;
        this.pinRepository = pinRepository;
        this.bookmarkRepository = bookmarkRepository;
        this.userRepository = userRepository;
        this.messageEnricher = messageEnricher;
        this.eventPublisher = eventPublisher;
    }

    @Transactional(readOnly = true)
    public ThreadResponse getThread(UUID actorId, UUID messageId) {
        Message target = messageRepository.findById(messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn"));

        channelAccessGuard.requireCanAccess(actorId, target.getChannelId());

        Message root = target.getParentId() != null
                ? messageRepository.findById(target.getParentId()).orElse(target)
                : target;

        List<Message> replies = messageRepository.findByChannelIdAndParentIdOrderBySeqAsc(
                root.getChannelId(), root.getId());

        List<Message> combined = new ArrayList<>(1 + replies.size());
        combined.add(root);
        combined.addAll(replies);

        List<MessageResponse> enriched = messageEnricher.enrichMessages(combined, actorId);
        return new ThreadResponse(enriched.getFirst(), enriched.subList(1, enriched.size()));
    }

    @Transactional
    public MessageResponse addReaction(UUID actorId, UUID messageId, String rawEmoji) {
        String emoji = normalizeEmoji(rawEmoji);
        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn"));

        channelAccessGuard.requireCanSend(actorId, message.getChannelId());
        if (message.getDeletedAt() != null) {
            throw new DomainException(HttpStatus.CONFLICT, "MESSAGE_DELETED", "Không thể thả biểu cảm vào tin nhắn đã xóa");
        }

        int inserted = reactionRepository.insertIgnore(messageId, actorId, emoji);
        if (inserted > 0) {
            MessageResponse broadcast = messageEnricher.enrichForBroadcast(message);
            eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.REACTIONS_UPDATED, message.getChannelId(), broadcast));
        }
        return messageEnricher.enrichOne(message, actorId);
    }

    @Transactional
    public MessageResponse removeReaction(UUID actorId, UUID messageId, String rawEmoji) {
        String emoji = normalizeEmoji(rawEmoji);
        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn"));

        channelAccessGuard.requireCanSend(actorId, message.getChannelId());

        int deleted = reactionRepository.deleteReaction(messageId, actorId, emoji);
        if (deleted > 0) {
            MessageResponse broadcast = messageEnricher.enrichForBroadcast(message);
            eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.REACTIONS_UPDATED, message.getChannelId(), broadcast));
        }
        return messageEnricher.enrichOne(message, actorId);
    }

    @Transactional
    public PinResult pinMessage(UUID actorId, UUID channelId, UUID messageId) {
        channelAccessGuard.requireCanSend(actorId, channelId);

        Message message = messageRepository.findByChannelIdAndId(channelId, messageId)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Tin nhắn không tồn tại trong kênh này"));

        if (message.getDeletedAt() != null) {
            throw new DomainException(HttpStatus.CONFLICT, "MESSAGE_DELETED", "Không thể ghim tin nhắn đã xóa");
        }

        int inserted = pinRepository.insertIgnore(channelId, messageId, actorId);
        Pin pin = pinRepository.findByChannelIdAndMessageId(channelId, messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, "PIN_ERROR", "Không thể ghim tin nhắn"));

        if (inserted > 0) {
            MessageResponse broadcast = messageEnricher.enrichForBroadcast(message);
            eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.PIN_UPDATED, channelId, broadcast));
        }

        String pinnedByName = userRepository.findById(pin.getPinnedBy())
                .map(User::getDisplayName)
                .orElse("Người dùng");
        MessageResponse enriched = messageEnricher.enrichOne(message, actorId);

        return new PinResult(
                new PinResponse(
                        pin.getId(),
                        pin.getChannelId(),
                        pin.getMessageId(),
                        pin.getPinnedBy(),
                        pinnedByName,
                        pin.getCreatedAt(),
                        enriched
                ),
                inserted > 0
        );
    }

    @Transactional
    public void unpinMessage(UUID actorId, UUID channelId, UUID messageId) {
        channelAccessGuard.requireCanSend(actorId, channelId);

        int deleted = pinRepository.deletePin(channelId, messageId);
        if (deleted > 0) {
            messageRepository.findByChannelIdAndId(channelId, messageId).ifPresent(msg -> {
                MessageResponse broadcast = messageEnricher.enrichForBroadcast(msg);
                eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.PIN_UPDATED, channelId, broadcast));
            });
        }
    }

    @Transactional(readOnly = true)
    public List<PinResponse> listPins(UUID actorId, UUID channelId) {
        channelAccessGuard.requireCanAccess(actorId, channelId);

        List<Pin> pins = pinRepository.findByChannelIdOrderByCreatedAtDesc(channelId);
        if (pins.isEmpty()) {
            return List.of();
        }

        List<UUID> msgIds = pins.stream().map(Pin::getMessageId).toList();
        Map<UUID, Message> msgById = messageRepository.findAllById(msgIds).stream()
                .filter(m -> m.getDeletedAt() == null)
                .collect(Collectors.toMap(Message::getId, Function.identity()));

        List<Pin> activePins = pins.stream()
                .filter(p -> msgById.containsKey(p.getMessageId()))
                .toList();
        if (activePins.isEmpty()) {
            return List.of();
        }

        List<Message> orderedMsgs = activePins.stream()
                .map(p -> msgById.get(p.getMessageId()))
                .toList();
        Map<UUID, MessageResponse> enrichedById = messageEnricher.enrichMessages(orderedMsgs, actorId).stream()
                .collect(Collectors.toMap(MessageResponse::id, Function.identity()));

        Set<UUID> pinnerIds = activePins.stream().map(Pin::getPinnedBy).collect(Collectors.toSet());
        Map<UUID, String> pinnerNames = userRepository.findAllById(pinnerIds).stream()
                .collect(Collectors.toMap(User::getId, User::getDisplayName));

        return activePins.stream()
                .map(pin -> new PinResponse(
                        pin.getId(),
                        pin.getChannelId(),
                        pin.getMessageId(),
                        pin.getPinnedBy(),
                        pinnerNames.getOrDefault(pin.getPinnedBy(), "Người dùng"),
                        pin.getCreatedAt(),
                        enrichedById.get(pin.getMessageId())
                ))
                .toList();
    }

    @Transactional
    public BookmarkResult addBookmark(UUID actorId, UUID messageId) {
        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn"));

        channelAccessGuard.requireCanAccess(actorId, message.getChannelId());
        if (message.getDeletedAt() != null) {
            throw new DomainException(HttpStatus.CONFLICT, "MESSAGE_DELETED", "Không thể lưu tin nhắn đã xóa");
        }

        int inserted = bookmarkRepository.insertIgnore(actorId, messageId);
        return new BookmarkResult(messageEnricher.enrichOne(message, actorId), inserted > 0);
    }

    @Transactional
    public void removeBookmark(UUID actorId, UUID messageId) {
        bookmarkRepository.deleteBookmark(actorId, messageId);
    }

    @Transactional(readOnly = true)
    public List<BookmarkResponse> listBookmarks(UUID actorId, UUID workspaceId) {
        List<Bookmark> bookmarks = bookmarkRepository.findByIdUserIdOrderByCreatedAtDesc(actorId);
        if (bookmarks.isEmpty()) {
            return List.of();
        }

        Map<UUID, Channel> accessibleChannels = loadAccessibleChannels(actorId, workspaceId);
        if (accessibleChannels.isEmpty()) {
            return List.of();
        }

        List<UUID> msgIds = bookmarks.stream().map(Bookmark::getMessageId).toList();
        Map<UUID, Message> msgById = messageRepository.findAllById(msgIds).stream()
                .filter(m -> m.getDeletedAt() == null && accessibleChannels.containsKey(m.getChannelId()))
                .collect(Collectors.toMap(Message::getId, Function.identity()));

        List<Bookmark> visible = bookmarks.stream()
                .filter(b -> msgById.containsKey(b.getMessageId()))
                .toList();
        if (visible.isEmpty()) {
            return List.of();
        }

        List<Message> orderedMsgs = visible.stream().map(b -> msgById.get(b.getMessageId())).toList();
        Map<UUID, MessageResponse> enrichedById = messageEnricher.enrichMessages(orderedMsgs, actorId).stream()
                .collect(Collectors.toMap(MessageResponse::id, Function.identity()));

        Map<UUID, String> channelDisplayNames = resolveChannelDisplayNames(accessibleChannels.values(), actorId);

        return visible.stream()
                .map(b -> {
                    Message msg = msgById.get(b.getMessageId());
                    Channel ch = accessibleChannels.get(msg.getChannelId());
                    return new BookmarkResponse(
                            msg.getId(),
                            ch.getId(),
                            ch.getWorkspaceId(),
                            ch.getKind(),
                            channelDisplayNames.getOrDefault(ch.getId(), ch.getName()),
                            b.getCreatedAt(),
                            enrichedById.get(msg.getId())
                    );
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public List<MentionItemResponse> listMentions(UUID actorId, UUID workspaceId) {
        List<Mention> mentions = mentionRepository.findByMentionedUserId(actorId);
        if (mentions.isEmpty()) {
            return List.of();
        }

        Map<UUID, Channel> accessibleChannels = loadAccessibleChannels(actorId, workspaceId);
        if (accessibleChannels.isEmpty()) {
            return List.of();
        }

        List<UUID> msgIds = mentions.stream().map(Mention::getMessageId).distinct().toList();
        List<Message> messages = messageRepository.findAllById(msgIds).stream()
                .filter(m -> m.getDeletedAt() == null && accessibleChannels.containsKey(m.getChannelId()))
                .sorted(Comparator.comparing(Message::getCreatedAt).reversed())
                .limit(50)
                .toList();
        if (messages.isEmpty()) {
            return List.of();
        }

        Map<UUID, MessageResponse> enrichedById = messageEnricher.enrichMessages(messages, actorId).stream()
                .collect(Collectors.toMap(MessageResponse::id, Function.identity()));
        Map<UUID, String> channelDisplayNames = resolveChannelDisplayNames(accessibleChannels.values(), actorId);

        return messages.stream()
                .map(msg -> {
                    Channel ch = accessibleChannels.get(msg.getChannelId());
                    return new MentionItemResponse(
                            msg.getId(),
                            ch.getId(),
                            ch.getWorkspaceId(),
                            ch.getKind(),
                            channelDisplayNames.getOrDefault(ch.getId(), ch.getName()),
                            enrichedById.get(msg.getId())
                    );
                })
                .toList();
    }

    private Map<UUID, Channel> loadAccessibleChannels(UUID actorId, UUID workspaceId) {
        List<ChannelMember> memberships = workspaceId != null
                ? channelMemberRepository.findByWorkspaceIdAndIdUserId(workspaceId, actorId)
                : channelMemberRepository.findByIdUserId(actorId);
        if (memberships.isEmpty()) {
            return Map.of();
        }

        Set<UUID> wsIds = memberships.stream().map(ChannelMember::getWorkspaceId).collect(Collectors.toSet());
        Set<UUID> activeWsIds = workspaceRepository.findAllById(wsIds).stream()
                .filter(ws -> ws.getDeletedAt() == null)
                .map(Workspace::getId)
                .collect(Collectors.toSet());

        List<UUID> channelIds = memberships.stream()
                .filter(cm -> activeWsIds.contains(cm.getWorkspaceId()))
                .map(cm -> cm.getId().getChannelId())
                .toList();
        if (channelIds.isEmpty()) {
            return Map.of();
        }

        return channelRepository.findAllById(channelIds).stream()
                .collect(Collectors.toMap(Channel::getId, Function.identity()));
    }

    private Map<UUID, String> resolveChannelDisplayNames(Iterable<Channel> channels, UUID actorId) {
        Set<UUID> dmPeerIds = new HashSet<>();
        Map<UUID, UUID> channelToPeer = new HashMap<>();
        for (Channel ch : channels) {
            if (ch.getKind() == ChannelKind.DM && ch.getDmKey() != null) {
                String[] parts = ch.getDmKey().split(":");
                if (parts.length == 2) {
                    try {
                        UUID u1 = UUID.fromString(parts[0]);
                        UUID u2 = UUID.fromString(parts[1]);
                        UUID peerId = u1.equals(actorId) ? u2 : u1;
                        dmPeerIds.add(peerId);
                        channelToPeer.put(ch.getId(), peerId);
                    } catch (IllegalArgumentException ignored) {
                        // keep fallback name
                    }
                }
            }
        }

        Map<UUID, String> peerNames = dmPeerIds.isEmpty()
                ? Map.of()
                : userRepository.findAllById(dmPeerIds).stream()
                        .collect(Collectors.toMap(User::getId, User::getDisplayName));

        Map<UUID, String> result = new HashMap<>();
        for (Channel ch : channels) {
            if (ch.getKind() == ChannelKind.DM) {
                UUID peerId = channelToPeer.get(ch.getId());
                result.put(ch.getId(), peerId != null ? peerNames.getOrDefault(peerId, "DM") : "DM");
            } else {
                result.put(ch.getId(), ch.getName() != null ? ch.getName() : "Kênh");
            }
        }
        return result;
    }

    private static String normalizeEmoji(String rawEmoji) {
        if (rawEmoji == null) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_EMOJI", "Emoji không hợp lệ");
        }
        String trimmed = rawEmoji.trim();
        if (trimmed.isEmpty() || trimmed.length() > 32) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_EMOJI", "Emoji phải từ 1 đến 32 ký tự");
        }
        return trimmed;
    }
}
