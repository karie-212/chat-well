package vn.chatwell.messaging;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;
import vn.chatwell.identity.User;
import vn.chatwell.identity.UserRepository;
import vn.chatwell.messaging.InteractionDtos.ReactionSummary;
import vn.chatwell.messaging.MessageDtos.MessageResponse;

@Component
public class MessageEnricher {

    private record ReplyStats(long count, Instant lastReplyAt) {
    }

    private final UserRepository userRepository;
    private final MessageRepository messageRepository;
    private final ReactionRepository reactionRepository;
    private final MentionRepository mentionRepository;
    private final PinRepository pinRepository;
    private final BookmarkRepository bookmarkRepository;

    public MessageEnricher(
            UserRepository userRepository,
            MessageRepository messageRepository,
            ReactionRepository reactionRepository,
            MentionRepository mentionRepository,
            PinRepository pinRepository,
            BookmarkRepository bookmarkRepository
    ) {
        this.userRepository = userRepository;
        this.messageRepository = messageRepository;
        this.reactionRepository = reactionRepository;
        this.mentionRepository = mentionRepository;
        this.pinRepository = pinRepository;
        this.bookmarkRepository = bookmarkRepository;
    }

    public MessageResponse enrichOne(Message message, UUID viewerId) {
        return enrichMessages(List.of(message), viewerId).getFirst();
    }

    public MessageResponse enrichForBroadcast(Message message) {
        return enrichMessages(List.of(message), null).getFirst();
    }

    public List<MessageResponse> enrichMessages(List<Message> messages, UUID viewerId) {
        if (messages.isEmpty()) {
            return List.of();
        }

        List<UUID> messageIds = messages.stream().map(Message::getId).toList();
        Set<UUID> senderIds = messages.stream().map(Message::getSenderId).collect(Collectors.toSet());

        Map<UUID, User> users = userRepository.findAllById(senderIds).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));

        Map<UUID, ReplyStats> replyStatsByParent = new HashMap<>();
        for (Object[] row : messageRepository.countActiveRepliesByParentIds(messageIds)) {
            UUID parentId = (UUID) row[0];
            long count = ((Number) row[1]).longValue();
            Instant lastReplyAt = (Instant) row[2];
            replyStatsByParent.put(parentId, new ReplyStats(count, lastReplyAt));
        }

        Map<UUID, Map<String, List<UUID>>> reactionsByMessage = new HashMap<>();
        for (Reaction r : reactionRepository.findByMessageIdInOrderByCreatedAtAsc(messageIds)) {
            reactionsByMessage
                    .computeIfAbsent(r.getMessageId(), k -> new LinkedHashMap<>())
                    .computeIfAbsent(r.getEmoji(), k -> new ArrayList<>())
                    .add(r.getUserId());
        }

        Map<UUID, List<UUID>> mentionsByMessage = new HashMap<>();
        for (Mention m : mentionRepository.findByMessageIdIn(messageIds)) {
            mentionsByMessage
                    .computeIfAbsent(m.getMessageId(), k -> new ArrayList<>())
                    .add(m.getMentionedUserId());
        }

        Set<UUID> pinnedIds = new HashSet<>();
        for (Pin p : pinRepository.findByMessageIdIn(messageIds)) {
            pinnedIds.add(p.getMessageId());
        }

        Set<UUID> bookmarkedIds = new HashSet<>();
        if (viewerId != null) {
            for (Bookmark b : bookmarkRepository.findByIdUserIdAndIdMessageIdIn(viewerId, messageIds)) {
                bookmarkedIds.add(b.getMessageId());
            }
        }

        List<MessageResponse> result = new ArrayList<>(messages.size());
        for (Message msg : messages) {
            User sender = users.get(msg.getSenderId());
            String senderName = sender != null ? sender.getDisplayName() : "Người dùng";
            ReplyStats stats = replyStatsByParent.get(msg.getId());
            long replyCount = stats != null ? stats.count() : 0L;
            Instant lastReplyAt = stats != null ? stats.lastReplyAt() : null;

            boolean deleted = msg.getDeletedAt() != null;
            List<ReactionSummary> reactionSummaries = deleted
                    ? List.of()
                    : toReactionSummaries(reactionsByMessage.get(msg.getId()));
            List<UUID> mentionedIds = deleted
                    ? List.of()
                    : List.copyOf(mentionsByMessage.getOrDefault(msg.getId(), List.of()));
            boolean pinned = !deleted && pinnedIds.contains(msg.getId());
            boolean bookmarked = !deleted && bookmarkedIds.contains(msg.getId());

            result.add(new MessageResponse(
                    msg.getId(),
                    msg.getChannelId(),
                    msg.getSeq(),
                    msg.getSenderId(),
                    senderName,
                    msg.getBody(),
                    msg.getParentId(),
                    msg.getClientMsgId(),
                    msg.getEditedAt(),
                    msg.getDeletedAt(),
                    msg.getCreatedAt(),
                    replyCount,
                    lastReplyAt,
                    reactionSummaries,
                    mentionedIds,
                    pinned,
                    bookmarked
            ));
        }
        return result;
    }

    private static List<ReactionSummary> toReactionSummaries(Map<String, List<UUID>> grouped) {
        if (grouped == null || grouped.isEmpty()) {
            return List.of();
        }
        List<ReactionSummary> list = new ArrayList<>(grouped.size());
        for (Map.Entry<String, List<UUID>> entry : grouped.entrySet()) {
            List<UUID> userIds = List.copyOf(entry.getValue());
            list.add(new ReactionSummary(entry.getKey(), userIds.size(), userIds));
        }
        return list;
    }
}
