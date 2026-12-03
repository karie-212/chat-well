package vn.chatwell.messaging;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.channel.Channel;
import vn.chatwell.channel.ChannelAccessGuard;
import vn.chatwell.channel.ChannelMemberRepository;
import vn.chatwell.channel.ChannelRepository;
import vn.chatwell.identity.User;
import vn.chatwell.identity.UserRepository;
import vn.chatwell.messaging.MessageDtos.MessagePageResponse;
import vn.chatwell.messaging.MessageDtos.MessageResponse;
import vn.chatwell.messaging.MessageDtos.SendMessageRequest;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.WorkspaceMember;
import vn.chatwell.workspace.WorkspaceMemberId;
import vn.chatwell.workspace.WorkspaceMemberRepository;

@Service
public class MessageService {

    public record SendResult(MessageResponse message, boolean created) {
    }

    private final MessageRepository messageRepository;
    private final ChannelRepository channelRepository;
    private final ChannelMemberRepository channelMemberRepository;
    private final ChannelAccessGuard channelAccessGuard;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final UserRepository userRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final StringRedisTemplate redisTemplate;

    public MessageService(
            MessageRepository messageRepository,
            ChannelRepository channelRepository,
            ChannelMemberRepository channelMemberRepository,
            ChannelAccessGuard channelAccessGuard,
            WorkspaceMemberRepository workspaceMemberRepository,
            UserRepository userRepository,
            ApplicationEventPublisher eventPublisher,
            StringRedisTemplate redisTemplate
    ) {
        this.messageRepository = messageRepository;
        this.channelRepository = channelRepository;
        this.channelMemberRepository = channelMemberRepository;
        this.channelAccessGuard = channelAccessGuard;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.userRepository = userRepository;
        this.eventPublisher = eventPublisher;
        this.redisTemplate = redisTemplate;
    }

    @Transactional
    public SendResult sendMessage(UUID senderId, UUID channelId, SendMessageRequest request) {
        Channel channel = channelAccessGuard.requireCanSend(senderId, channelId);

        String clientMsgId = request.clientMsgId().trim();
        String body = request.body().trim();
        if (body.isEmpty()) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "EMPTY_MESSAGE", "Nội dung tin nhắn không được trống");
        }

        if (request.parentId() != null && !messageRepository.existsByChannelIdAndId(channelId, request.parentId())) {
            throw new DomainException(HttpStatus.NOT_FOUND, "PARENT_NOT_FOUND", "Tin nhắn gốc không tồn tại trong kênh này");
        }

        // Fast path for duplicate retries before taking row lock
        Optional<Message> alreadySent = messageRepository.findByChannelIdAndSenderIdAndClientMsgId(
                channelId, senderId, clientMsgId);
        if (alreadySent.isPresent()) {
            return new SendResult(toResponse(alreadySent.get(), resolveDisplayName(senderId)), false);
        }

        // Serialize senders in the same channel and re-check idempotency under lock
        channelRepository.lockChannelRow(channelId);
        Optional<Message> raced = messageRepository.findByChannelIdAndSenderIdAndClientMsgId(
                channelId, senderId, clientMsgId);
        if (raced.isPresent()) {
            return new SendResult(toResponse(raced.get(), resolveDisplayName(senderId)), false);
        }

        enforceSlowmodeIfNeeded(channel, senderId);

        long nextSeq = channelRepository.incrementAndGetSeq(channelId);
        Message saved = messageRepository.saveAndFlush(new Message(
                channelId,
                nextSeq,
                senderId,
                body,
                request.parentId(),
                clientMsgId
        ));
        channelMemberRepository.markReadUpTo(channelId, senderId, nextSeq);

        MessageResponse response = toResponse(saved, resolveDisplayName(senderId));
        eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.CREATED, channelId, response));
        return new SendResult(response, true);
    }

    @Transactional(readOnly = true)
    public MessagePageResponse listMessages(
            UUID actorId,
            UUID channelId,
            Long beforeSeq,
            Long afterSeq,
            int requestedLimit
    ) {
        channelAccessGuard.requireCanAccess(actorId, channelId);

        if (beforeSeq != null && afterSeq != null) {
            throw new DomainException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_PAGINATION",
                    "Không thể truyền đồng thời beforeSeq và afterSeq"
            );
        }

        int limit = Math.clamp(requestedLimit, 1, 100);
        PageRequest pageRequest = PageRequest.of(0, limit + 1);

        List<Message> raw;
        boolean reverseForAscending;
        if (afterSeq != null) {
            raw = messageRepository.findAfterSeq(channelId, afterSeq, pageRequest);
            reverseForAscending = false;
        } else if (beforeSeq != null) {
            raw = messageRepository.findBeforeSeq(channelId, beforeSeq, pageRequest);
            reverseForAscending = true;
        } else {
            raw = messageRepository.findLatest(channelId, pageRequest);
            reverseForAscending = true;
        }

        boolean hasMore = raw.size() > limit;
        List<Message> page = new ArrayList<>(hasMore ? raw.subList(0, limit) : raw);
        if (reverseForAscending) {
            Collections.reverse(page);
        }

        Set<UUID> senderIds = page.stream().map(Message::getSenderId).collect(Collectors.toSet());
        Map<UUID, User> users = senderIds.isEmpty()
                ? Map.of()
                : userRepository.findAllById(senderIds).stream()
                        .collect(Collectors.toMap(User::getId, Function.identity()));

        List<MessageResponse> items = page.stream()
                .map(msg -> {
                    User sender = users.get(msg.getSenderId());
                    String name = sender != null ? sender.getDisplayName() : "Người dùng";
                    return toResponse(msg, name);
                })
                .toList();

        Long nextBeforeSeq = !items.isEmpty() ? items.getFirst().seq() : null;
        Long nextAfterSeq = !items.isEmpty() ? items.getLast().seq() : null;

        return new MessagePageResponse(items, hasMore, nextBeforeSeq, nextAfterSeq);
    }

    @Transactional
    public MessageResponse editMessage(UUID actorId, UUID messageId, String newBody) {
        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn"));

        channelAccessGuard.requireCanSend(actorId, message.getChannelId());

        if (!message.getSenderId().equals(actorId)) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Bạn chỉ có thể sửa tin nhắn của chính mình");
        }
        if (message.getDeletedAt() != null) {
            throw new DomainException(HttpStatus.CONFLICT, "MESSAGE_DELETED", "Không thể sửa tin nhắn đã xóa");
        }

        String trimmed = newBody.trim();
        if (trimmed.isEmpty()) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "EMPTY_MESSAGE", "Nội dung tin nhắn không được trống");
        }

        message.edit(trimmed, Instant.now());
        Message saved = messageRepository.saveAndFlush(message);
        MessageResponse response = toResponse(saved, resolveDisplayName(saved.getSenderId()));
        eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.EDITED, saved.getChannelId(), response));
        return response;
    }

    @Transactional
    public MessageResponse deleteMessage(UUID actorId, UUID messageId) {
        Message message = messageRepository.findById(messageId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn"));

        Channel channel = channelAccessGuard.requireCanAccess(actorId, message.getChannelId());

        boolean isSender = message.getSenderId().equals(actorId);
        boolean isModerator = workspaceMemberRepository
                .findById(new WorkspaceMemberId(channel.getWorkspaceId(), actorId))
                .map(WorkspaceMember::getRole)
                .map(role -> role.canManageInvites())
                .orElse(false);

        if (!isSender && !isModerator) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Bạn không có quyền xóa tin nhắn này");
        }

        boolean newlyDeleted = message.getDeletedAt() == null;
        if (newlyDeleted) {
            message.softDelete(Instant.now());
            message = messageRepository.saveAndFlush(message);
        }

        MessageResponse response = toResponse(message, resolveDisplayName(message.getSenderId()));
        if (newlyDeleted) {
            eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.DELETED, message.getChannelId(), response));
        }
        return response;
    }

    private void enforceSlowmodeIfNeeded(Channel channel, UUID senderId) {
        int slowmodeSeconds = channel.getSlowmodeSeconds();
        if (slowmodeSeconds <= 0) {
            return;
        }
        boolean isModerator = workspaceMemberRepository
                .findById(new WorkspaceMemberId(channel.getWorkspaceId(), senderId))
                .map(WorkspaceMember::getRole)
                .map(role -> role.canManageInvites())
                .orElse(false);
        if (isModerator) {
            return;
        }
        String key = "chatwell:slowmode:" + channel.getId() + ":" + senderId;
        Boolean acquired = redisTemplate.opsForValue().setIfAbsent(key, "1", Duration.ofSeconds(slowmodeSeconds));
        if (!Boolean.TRUE.equals(acquired)) {
            Long ttl = redisTemplate.getExpire(key);
            long waitSec = ttl != null && ttl > 0 ? ttl : slowmodeSeconds;
            throw new DomainException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    "SLOWMODE_ACTIVE",
                    "Chế độ chậm đang bật — vui lòng chờ " + waitSec + " giây"
            );
        }
    }

    private String resolveDisplayName(UUID userId) {
        return userRepository.findById(userId)
                .map(User::getDisplayName)
                .orElse("Người dùng");
    }

    private static MessageResponse toResponse(Message msg, String senderDisplayName) {
        return new MessageResponse(
                msg.getId(),
                msg.getChannelId(),
                msg.getSeq(),
                msg.getSenderId(),
                senderDisplayName,
                msg.getBody(),
                msg.getParentId(),
                msg.getClientMsgId(),
                msg.getEditedAt(),
                msg.getDeletedAt(),
                msg.getCreatedAt()
        );
    }
}
