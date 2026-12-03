package vn.chatwell.messaging;

import java.text.Normalizer;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;
import vn.chatwell.channel.ChannelMember;
import vn.chatwell.channel.ChannelMemberRepository;
import vn.chatwell.identity.User;
import vn.chatwell.identity.UserRepository;

@Component
public class MentionSyncService {

    private static final Pattern FENCED_CODE_PATTERN = Pattern.compile("```[\\s\\S]*?```");
    private static final Pattern INLINE_CODE_PATTERN = Pattern.compile("`[^`\\n]*`");
    private static final Pattern MENTION_TOKEN_PATTERN = Pattern.compile("(?<![a-zA-Z0-9_.-])@([a-zA-Z0-9_.-]{1,64})");

    private final ChannelMemberRepository channelMemberRepository;
    private final UserRepository userRepository;
    private final MentionRepository mentionRepository;

    public MentionSyncService(
            ChannelMemberRepository channelMemberRepository,
            UserRepository userRepository,
            MentionRepository mentionRepository
    ) {
        this.channelMemberRepository = channelMemberRepository;
        this.userRepository = userRepository;
        this.mentionRepository = mentionRepository;
    }

    public List<UUID> syncMentions(
            UUID channelId,
            UUID messageId,
            String body,
            List<UUID> explicitUserIds,
            boolean replaceExisting
    ) {
        if (replaceExisting) {
            mentionRepository.deleteByMessageId(messageId);
            mentionRepository.flush();
        }

        Set<String> tokens = extractMentionTokens(body);
        boolean hasExplicit = explicitUserIds != null && !explicitUserIds.isEmpty();
        if (tokens.isEmpty() && !hasExplicit) {
            return List.of();
        }

        Set<UUID> channelMemberIds = new HashSet<>();
        for (ChannelMember member : channelMemberRepository.findByIdChannelId(channelId)) {
            channelMemberIds.add(member.getId().getUserId());
        }
        if (channelMemberIds.isEmpty()) {
            return List.of();
        }

        Set<UUID> resolved = new LinkedHashSet<>();
        if (hasExplicit) {
            for (UUID candidate : explicitUserIds) {
                if (candidate != null && channelMemberIds.contains(candidate)) {
                    resolved.add(candidate);
                }
            }
        }

        if (!tokens.isEmpty()) {
            List<User> members = userRepository.findAllById(channelMemberIds);
            Map<String, UUID> handleToUser = new HashMap<>();
            for (User user : members) {
                registerHandles(handleToUser, user);
            }
            for (String token : tokens) {
                UUID matched = handleToUser.get(token);
                if (matched != null) {
                    resolved.add(matched);
                }
            }
        }

        if (resolved.isEmpty()) {
            return List.of();
        }

        List<Mention> mentions = resolved.stream()
                .map(uid -> new Mention(messageId, uid))
                .toList();
        mentionRepository.saveAllAndFlush(mentions);
        return List.copyOf(resolved);
    }

    public void clearMentions(UUID messageId) {
        mentionRepository.deleteByMessageId(messageId);
        mentionRepository.flush();
    }

    static Set<String> extractMentionTokens(String body) {
        if (body == null || body.isBlank() || !body.contains("@")) {
            return Set.of();
        }
        String withoutFences = FENCED_CODE_PATTERN.matcher(body).replaceAll(" ");
        String stripped = INLINE_CODE_PATTERN.matcher(withoutFences).replaceAll(" ");

        Set<String> tokens = new LinkedHashSet<>();
        Matcher matcher = MENTION_TOKEN_PATTERN.matcher(stripped);
        while (matcher.find()) {
            String raw = matcher.group(1);
            // Trim trailing sentence punctuation like "."
            while (raw.endsWith(".") && raw.length() > 1) {
                raw = raw.substring(0, raw.length() - 1);
            }
            if (!raw.isEmpty()) {
                tokens.add(raw.toLowerCase(Locale.ROOT));
            }
        }
        return tokens;
    }

    private static void registerHandles(Map<String, UUID> map, User user) {
        UUID id = user.getId();
        String email = user.getEmail();
        if (email != null) {
            int atIdx = email.indexOf('@');
            if (atIdx > 0) {
                String local = email.substring(0, atIdx).toLowerCase(Locale.ROOT);
                map.putIfAbsent(local, id);
                String sanitized = local.replaceAll("[^a-z0-9_.-]", "");
                if (!sanitized.isEmpty()) {
                    map.putIfAbsent(sanitized, id);
                }
            }
        }
        String displayName = user.getDisplayName();
        if (displayName != null && !displayName.isBlank()) {
            String ascii = foldToAscii(displayName).toLowerCase(Locale.ROOT);
            String compact = ascii.replaceAll("[^a-z0-9_.-]+", "");
            String underscored = ascii.trim().replaceAll("\\s+", "_").replaceAll("[^a-z0-9_.-]", "");
            if (!compact.isEmpty()) {
                map.putIfAbsent(compact, id);
            }
            if (!underscored.isEmpty()) {
                map.putIfAbsent(underscored, id);
            }
        }
    }

    private static String foldToAscii(String input) {
        String normalized = Normalizer.normalize(input, Normalizer.Form.NFD);
        return normalized
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D');
    }
}
