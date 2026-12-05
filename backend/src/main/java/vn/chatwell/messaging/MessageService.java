package vn.chatwell.messaging;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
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
    private final PinRepository pinRepository;
    private final MentionSyncService mentionSyncService;
    private final MessageEnricher messageEnricher;
    private final ApplicationEventPublisher eventPublisher;
    private final StringRedisTemplate redisTemplate;

    public MessageService(
            MessageRepository messageRepository,
            ChannelRepository channelRepository,
            ChannelMemberRepository channelMemberRepository,
            ChannelAccessGuard channelAccessGuard,
            WorkspaceMemberRepository workspaceMemberRepository,
            PinRepository pinRepository,
            MentionSyncService mentionSyncService,
            MessageEnricher messageEnricher,
            ApplicationEventPublisher eventPublisher,
            StringRedisTemplate redisTemplate
    ) {
        this.messageRepository = messageRepository;
        this.channelRepository = channelRepository;
        this.channelMemberRepository = channelMemberRepository;
        this.channelAccessGuard = channelAccessGuard;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.pinRepository = pinRepository;
        this.mentionSyncService = mentionSyncService;
        this.messageEnricher = messageEnricher;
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

        // Fast path for duplicate retries before checking mutable parent state or taking row lock
        Optional<Message> alreadySent = messageRepository.findByChannelIdAndSenderIdAndClientMsgId(
                channelId, senderId, clientMsgId);
        if (alreadySent.isPresent()) {
            return new SendResult(messageEnricher.enrichOne(alreadySent.get(), senderId), false);
        }

        if (request.parentId() != null) {
            Message parent = messageRepository.findByChannelIdAndId(channelId, request.parentId())
                    .orElseThrow(() -> new DomainException(
                            HttpStatus.NOT_FOUND, "PARENT_NOT_FOUND", "Tin nhắn gốc không tồn tại trong kênh này"));
            if (parent.getDeletedAt() != null) {
                throw new DomainException(
                        HttpStatus.CONFLICT, "PARENT_DELETED", "Không thể trả lời tin nhắn đã bị xóa");
            }
            if (parent.getParentId() != null) {
                throw new DomainException(
                        HttpStatus.BAD_REQUEST, "NESTED_THREAD_NOT_ALLOWED", "Chỉ hỗ trợ trả lời vào tin nhắn gốc của thread");
            }
        }

        // Serialize senders in the same channel and re-check idempotency under lock
        channelRepository.lockChannelRow(channelId);
        Optional<Message> raced = messageRepository.findByChannelIdAndSenderIdAndClientMsgId(
                channelId, senderId, clientMsgId);
        if (raced.isPresent()) {
            return new SendResult(messageEnricher.enrichOne(raced.get(), senderId), false);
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
        mentionSyncService.syncMentions(channelId, saved.getId(), body, request.mentionedUserIds(), false);
        channelMemberRepository.markReadUpTo(channelId, senderId, nextSeq);

        MessageResponse broadcast = messageEnricher.enrichForBroadcast(saved);
        eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.CREATED, channelId, broadcast));
        return new SendResult(broadcast, true);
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

        List<MessageResponse> items = messageEnricher.enrichMessages(page, actorId);
        Long nextBeforeSeq = !items.isEmpty() ? items.getFirst().seq() : null;
        Long nextAfterSeq = !items.isEmpty() ? items.getLast().seq() : null;

        return new MessagePageResponse(items, hasMore, nextBeforeSeq, nextAfterSeq);
    }

    @Transactional
    public MessageResponse editMessage(UUID actorId, UUID messageId, String newBody) {
        return editMessage(actorId, messageId, newBody, null);
    }

    @Transactional
    public MessageResponse editMessage(UUID actorId, UUID messageId, String newBody, List<UUID> mentionedUserIds) {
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
        mentionSyncService.syncMentions(saved.getChannelId(), saved.getId(), trimmed, mentionedUserIds, true);

        MessageResponse broadcast = messageEnricher.enrichForBroadcast(saved);
        eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.EDITED, saved.getChannelId(), broadcast));
        return messageEnricher.enrichOne(saved, actorId);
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
            mentionSyncService.clearMentions(message.getId());
            pinRepository.deletePin(message.getChannelId(), message.getId());
        }

        MessageResponse broadcast = messageEnricher.enrichForBroadcast(message);
        if (newlyDeleted) {
            eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.DELETED, message.getChannelId(), broadcast));
        }
        return broadcast;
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
}
