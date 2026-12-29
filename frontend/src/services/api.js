import { apiClient, clearAuthTokens, getRefreshToken, setAuthTokens } from '@/services/apiClient';
import { ROLE_LABELS } from '@/constants/rbac';
import {
  normalizeNotificationPrefs,
  prefAliasesFor,
} from '@/utils/notifications';

/**
 * Phase 12 — plain async API functions for every backend area
 * (all under /api/v1, cookie auth via apiClient).
 *
 * Backend response shapes (verified against backend/src/routes + services):
 * - Lists:      { items, page, limit, total, hasMore }  (conversations: { items, page, limit })
 * - Single:     { user } / { post } / { comment } / { reply } / { review } /
 *               { item } / { member } / { report } / { category } /
 *               { announcement } / { settings } / { conversation } /
 *               { group } / { message } / { notification } / { preferences }
 * - Toggles:    { reaction } / { bookmarked } / { following } / { blocked } /
 *               { joined } / { reacted, type } / { emoji } / { isPinned } /
 *               { deleted } / { markedAllRead }
 * - Admin dash: { stats: {...}, queues: { pendingApprovals, recentReports } }
 * - Analytics:  { days, memberGrowth, postGrowth, commentGrowth, postsByType,
 *                 postsByCategory, membersByRole, membersByStatus,
 *                 reportsByStatus, messaging: { conversationCount, messageCount } }
 * - Storage:    providers { providers }, google/connect { url, scope },
 *               google/status { provider, connected, status, scope,
 *               quotaUsedBytes, quotaLimitBytes, lastCheckedAt },
 *               upload { storageFile, attachmentId, sharingSummary }
 * - Search:     { query, posts, members, reviews, categories }
 * - Categories/challenges/reading-lists-me: { items }
 * - Notifications list also carries { unreadCount }; newer backends
 *   paginate it by cursor ({ nextCursor, hasMore }) and accept
 *   ?unreadOnly=true&type=<one>. Mark-unread / delete / clear-read and
 *   expanded preference keys are called defensively (see
 *   notificationsApi) so a legacy backend fails those actions
 *   cleanly instead of breaking the list.
 *
 * Normalizers below map those shapes to the UI shapes the Phase 2–6
 * components already render (id instead of _id, author object instead of
 * populated authorId, reactions instead of reactionCounts, ...).
 * Fields the backend does not provide are left empty/zero — never faked.
 */

const REACTION_KEYS = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'insightful'];

export function idOf(doc) {
  if (!doc) return '';
  if (typeof doc === 'string') return doc;
  return String(doc.id || doc._id || '');
}

function authorOf(populated) {
  if (!populated || typeof populated === 'string') {
    return { id: idOf(populated), fullName: '', username: '', avatarUrl: '' };
  }
  return {
    id: idOf(populated),
    fullName: populated.fullName || '',
    username: populated.username || '',
    avatarUrl: populated.avatarUrl || '',
    role: populated.role || 'member',
    roleLabel: ROLE_LABELS[populated.role]?.bn || '',
  };
}

export function normalizeUser(user) {
  if (!user) return null;
  return {
    ...user,
    id: idOf(user),
    fullName: user.fullName || '',
    username: user.username || '',
    avatarUrl: user.avatarUrl || '',
    coverUrl: user.coverUrl || '',
    bio: user.bio || '',
    location: user.location || '',
    interests: user.interests || [],
    favoriteGenres: user.favoriteGenres || [],
    role: user.role || 'member',
    roleLabel: ROLE_LABELS[user.role]?.bn || 'সদস্য',
    status: user.status || 'active',
    joinedAt: user.createdAt || user.joinedAt || null,
    isFeatured: false,
    privacy: user.privacy || {
      showLocation: true,
      showReadingLists: true,
      allowMessages: true,
      showOnlineStatus: true,
      showLastSeen: true,
      readReceipts: true,
    },
    stats: user.stats || {},
    // Viewer-relative block state (profile/directory payloads).
    // Undefined (not false) when the backend did not report it, so
    // session-known block state is never wiped by a thinner payload.
    isBlocked:
      user.isBlocked != null
        ? Boolean(user.isBlocked)
        : user.blocked != null
          ? Boolean(user.blocked)
          : undefined,
    followersCount: user.stats?.followersCount ?? user.followersCount ?? null,
    followingCount: user.stats?.followingCount ?? user.followingCount ?? null,
    // Presence, only when the payload actually carries it (privacy
    // stripping happens server-side; undefined = unknown, hide UI).
    online:
      user.online != null
        ? Boolean(user.online)
        : user.isOnline != null
          ? Boolean(user.isOnline)
          : undefined,
    lastSeen: user.lastSeenAt || user.lastSeen || null,
    // Viewer-relative follow state (profile/directory payloads); direct
    // messaging needs isMutual. Absent on auth payloads -> false.
    isFollowing: Boolean(user.isFollowing),
    followsMe: Boolean(user.followsMe),
    isMutual: Boolean(user.isMutual),
    isModerator: ['super_admin', 'admin', 'moderator', 'content_moderator'].includes(user.role),
  };
}

export function normalizeComment(comment) {
  if (!comment) return null;
  // GET /users/:id/comments rows may populate the parent post (as
  // `post`, or postId as an object) so a profile can show which
  // discussion a comment belongs to. Absent on post-thread rows.
  const post =
    comment.post && typeof comment.post === 'object'
      ? comment.post
      : comment.postId && typeof comment.postId === 'object'
        ? comment.postId
        : null;
  const postAuthor = post ? authorOf(post.authorId || post.author) : null;
  return {
    id: idOf(comment),
    postId: idOf(comment.postId) || idOf(post),
    parentCommentId: comment.parentCommentId ? idOf(comment.parentCommentId) : null,
    author: authorOf(comment.authorId || comment.author),
    content: comment.deletedAt ? '' : comment.content || '',
    createdAt: comment.createdAt,
    editedAt: comment.editedAt || null,
    likeCount: comment.reactionCount || 0,
    // Backend list endpoints do not report the viewer's own reaction.
    likedByMe: Boolean(comment.likedByMe),
    replies: (comment.replies || []).map(normalizeComment),
    deletedAt: comment.deletedAt || null,
    // Community-group moderation fields (undefined = payload did not
    // say; null viewerGroupRole = known non-member). Preserved so
    // group owner/admin/moderator delete buttons can render.
    canDelete: typeof comment.canDelete === 'boolean' ? comment.canDelete : undefined,
    viewerGroupRole:
      comment.viewerGroupRole ?? comment.groupViewerRole ?? comment.myGroupRole ?? undefined,
    authorGroupRole:
      comment.authorGroupRole ?? comment.groupAuthorRole ?? comment.authorRoleInGroup ?? undefined,
    groupId: idOf(comment.groupId) || idOf(comment.communityGroupId) || '',
    postAuthor: postAuthor?.fullName ? postAuthor : null,
    postContent: post?.content || '',
  };
}

/** One row of GET /posts/:id/reactions — user may arrive populated under
 *  userId / user / authorId, or the row itself may be the user. */
export function normalizeReactor(row) {
  if (!row) return null;
  const user = row.userId || row.user || row.authorId || row.author || row;
  return {
    id: idOf(row) || idOf(user),
    type: row.type || row.reaction || 'like',
    createdAt: row.createdAt || null,
    user: authorOf(user),
  };
}

export function normalizePost(post) {
  if (!post) return null;
  const counts = post.reactionCounts || post.reactions || {};
  // Community-group provenance: a public group post can appear in the
  // feed of a non-member. Keep group identity + viewer membership /
  // role / delete flags (undefined = payload did not say, so member
  // UI is never hidden on a guess; null role/status = known
  // non-member) instead of dropping them here.
  const rawGroup =
    (post.group && typeof post.group === 'object' ? post.group : null) ||
    (post.communityGroup && typeof post.communityGroup === 'object'
      ? post.communityGroup
      : null) ||
    (post.groupId && typeof post.groupId === 'object' ? post.groupId : null) ||
    (post.communityGroupId && typeof post.communityGroupId === 'object'
      ? post.communityGroupId
      : null);
  const groupId =
    idOf(rawGroup) || idOf(post.groupId) || idOf(post.communityGroupId) || '';
  const groupSlug = post.groupSlug || post.communityGroupSlug || rawGroup?.slug || '';
  const groupName = post.groupName || post.communityGroupName || rawGroup?.name || '';
  const group =
    groupId || groupSlug || groupName
      ? {
          id: groupId,
          slug: groupSlug,
          name: groupName,
          privacy: rawGroup?.privacy || post.groupPrivacy || undefined,
          ownerId: idOf(rawGroup?.ownerId) || idOf(post.groupOwnerId) || '',
          viewerRole: rawGroup?.viewerRole ?? rawGroup?.viewerGroupRole ?? undefined,
          myRole: rawGroup?.myRole ?? undefined,
          myStatus: rawGroup?.myStatus ?? rawGroup?.viewerStatus ?? undefined,
          isMember:
            typeof rawGroup?.isMember === 'boolean'
              ? rawGroup.isMember
              : typeof rawGroup?.viewerIsMember === 'boolean'
                ? rawGroup.viewerIsMember
                : undefined,
        }
      : null;
  const reactions = Object.fromEntries(REACTION_KEYS.map((k) => [k, counts[k] || 0]));
  return {
    id: idOf(post),
    author: authorOf(post.authorId || post.author),
    postType: post.postType || 'general',
    category: post.category || '',
    visibility: post.visibility || 'public',
    status: post.status || 'published',
    // Group posts pin via pinnedInGroup; feed posts via isPinned.
    isPinned: Boolean(post.isPinned ?? post.pinnedInGroup ?? post.pinned),
    pinnedInGroup: Boolean(post.pinnedInGroup ?? post.isPinned ?? post.pinned),
    isFollowingAuthor: false,
    // Explicit null = cleared by an edit (must survive merging);
    // absent = unknown, normalized to undefined.
    bookMeta:
      post.bookMeta === null
        ? null
        : post.bookMeta && post.bookMeta.title
          ? {
              title: post.bookMeta.title,
              bookAuthor: post.bookMeta.bookAuthor || '',
              rating: post.bookMeta.rating || 0,
            }
          : undefined,
    content: post.deletedAt ? '' : post.content || '',
    // Backend returns media: [{ url, publicId, alt, width?, height? }]
    // (Cloudinary feed photos). Keep dimensions for aspect-ratio layout.
    media: (post.media || [])
      .filter((m) => m && m.url)
      .map((m) => ({
        ...m,
        id: idOf(m) || m.publicId || m.url,
        width: m.width || null,
        height: m.height || null,
      })),
    mediaIds: (post.mediaIds || []).map((m) => idOf(m)),
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    reactions,
    totalReactions:
      post.totalReactions ?? Object.values(reactions).reduce((sum, n) => sum + n, 0),
    myReaction: post.myReaction || null,
    isBookmarked: Boolean(post.isBookmarked),
    reactors: (post.reactors || []).map(normalizeReactor),
    shareCount: post.shareCount || 0,
    commentCount: post.commentCount ?? (post.comments || []).length,
    comments: (post.comments || []).map(normalizeComment),
    deletedAt: post.deletedAt || null,
    group,
    communityGroup: group,
    groupId,
    communityGroupId: groupId,
    groupSlug,
    groupName,
    groupOwnerId: group?.ownerId || '',
    viewerGroupRole:
      post.viewerGroupRole ?? post.groupViewerRole ?? post.myGroupRole ??
      group?.viewerRole ?? group?.myRole ?? undefined,
    authorGroupRole:
      post.authorGroupRole ?? post.groupAuthorRole ?? post.authorRoleInGroup ?? undefined,
    canDelete: typeof post.canDelete === 'boolean' ? post.canDelete : undefined,
    isGroupMember:
      typeof post.isGroupMember === 'boolean'
        ? post.isGroupMember
        : typeof post.viewerIsMember === 'boolean'
          ? post.viewerIsMember
          : typeof post.viewerIsGroupMember === 'boolean'
            ? post.viewerIsGroupMember
            : typeof post.isMember === 'boolean'
              ? post.isMember
              : group?.isMember,
    viewerGroupStatus:
      post.viewerGroupStatus ?? post.myGroupStatus ?? post.viewerMembershipStatus ??
      group?.myStatus ?? undefined,
    canInteract: typeof post.canInteract === 'boolean' ? post.canInteract : undefined,
    canReact: typeof post.canReact === 'boolean' ? post.canReact : undefined,
    canComment: typeof post.canComment === 'boolean' ? post.canComment : undefined,
  };
}

export function normalizeReview(review) {
  if (!review) return null;
  const author = authorOf(review.authorId);
  return {
    id: idOf(review),
    bookTitle: review.bookTitle || '',
    author: review.bookAuthor || '',
    genre: review.genre || '',
    rating: review.rating || 0,
    reviewerId: author.id,
    reviewerUsername: author.username,
    reviewerName: author.fullName,
    coverUrl: review.coverUrl || '',
    review: review.review || '',
    readingExperience: review.readingExperience || '',
    createdAt: review.createdAt,
  };
}

export function normalizeReadingItem(item, ownerUsername = '') {
  if (!item) return null;
  return {
    id: idOf(item),
    ownerUsername,
    shelf: item.shelf,
    title: item.title || '',
    author: item.author || '',
    genre: item.genre || '',
    addedAt: item.createdAt,
  };
}

export function normalizeChallenge(challenge) {
  if (!challenge) return null;
  return {
    id: idOf(challenge),
    titleBn: challenge.titleBn || '',
    titleEn: challenge.titleEn || '',
    descriptionBn: challenge.descriptionBn || '',
    descriptionEn: challenge.descriptionEn || '',
    type: challenge.type || 'monthly',
    target: challenge.target || 0,
    unitBn: challenge.unitBn || 'বই',
    unitEn: challenge.unitEn || 'books',
    deadline: challenge.deadline,
    participants: challenge.participantsCount ?? challenge.participants ?? 0,
    // Backend merges the viewer's participation (joined/progress).
    progress: challenge.progress || 0,
    completedAt: challenge.completedAt || null,
    joined: Boolean(challenge.joined),
  };
}

const NOTIFICATION_TEXT = {
  reaction: { bn: 'আপনার পোস্টে রিঅ্যাক্ট করেছেন।', en: 'reacted to your post.' },
  comment: { bn: 'আপনার পোস্টে মন্তব্য করেছেন।', en: 'commented on your post.' },
  reply: { bn: 'আপনার মন্তব্যের উত্তর দিয়েছেন।', en: 'replied to your comment.' },
  mention: { bn: 'একটি মন্তব্যে আপনাকে মেনশন করেছেন।', en: 'mentioned you in a comment.' },
  follow: {
    bn: 'আপনাকে ফলো করেছেন। Follow back করলেই Messenger-এ চ্যাট করতে পারবেন।',
    en: 'started following you. Follow back to chat on Messenger.',
  },
  follow_back: {
    bn: 'এর সঙ্গে এখন আপনি Messenger-এ চ্যাট করতে পারবেন! 🎉',
    en: '— you can now chat together on Messenger! 🎉',
  },
  message: { bn: 'আপনাকে একটি নতুন বার্তা পাঠিয়েছেন।', en: 'sent you a new message.' },
  group_invite: { bn: 'আপনাকে একটি গ্রুপে যোগ করেছেন।', en: 'added you to a group.' },
  group_update: { bn: 'গ্রুপে একটি আপডেট আছে।', en: 'posted a group update.' },
  community_group_join_request: {
    bn: 'আপনার গ্রুপে যোগ দেওয়ার অনুরোধ পাঠিয়েছেন।',
    en: 'requested to join your group.',
  },
  community_group_approved: {
    bn: 'গ্রুপে আপনার যোগদানের অনুরোধ অনুমোদন করেছেন।',
    en: 'approved your request to join the group.',
  },
  community_group_invite: {
    bn: 'আপনাকে একটি গ্রুপে যোগ দেওয়ার আমন্ত্রণ জানিয়েছেন।',
    en: 'invited you to join a group.',
  },
  community_group_post: {
    bn: 'গ্রুপে একটি নতুন পোস্ট করেছেন।',
    en: 'posted in the group.',
  },
  announcement: { bn: 'নতুন ঘোষণা প্রকাশিত হয়েছে।', en: 'published a new announcement.' },
  membership_approved: { bn: 'আপনার সদস্যপদ অনুমোদিত হয়েছে।', en: 'approved your membership.' },
  moderation: { bn: 'মডারেশন সংক্রান্ত আপডেট।', en: 'sent a moderation update.' },
};

// Bodies that are content snippets (comment text, message preview…)
// render as a secondary line under the localized predicate instead of
// replacing it. Bilingual "bn / en" bodies and the reaction body
// ("@user reacted love to your post") duplicate the predicate, so
// they are dropped.
const SNIPPET_TYPES = new Set([
  'comment',
  'reply',
  'mention',
  'message',
  'group_update',
  'community_group_post',
  'announcement',
  'moderation',
]);

function notificationActor(populated) {
  const actor = authorOf(populated);
  return {
    id: actor.id,
    name: actor.fullName,
    username: actor.username,
    avatarUrl: actor.avatarUrl || '',
  };
}

export function normalizeNotification(notification) {
  if (!notification) return null;
  // Actor may arrive as populated actorId (list), a bare id (socket
  // payload before population), actor/latestActor, or actors[] on a
  // server-aggregated group row.
  const rawActors = Array.isArray(notification.latestActorIds)
    ? notification.latestActorIds.filter((a) => a && typeof a === 'object')
    : Array.isArray(notification.actors)
      ? notification.actors
      : Array.isArray(notification.actorIds)
        ? notification.actorIds.filter((a) => a && typeof a === 'object')
        : [];
  const actors = rawActors.map(notificationActor).filter((a) => a.id || a.name);
  const actor = notificationActor(
    notification.actorId || notification.actor || notification.latestActor || rawActors[0]
  );
  const fallback = NOTIFICATION_TEXT[notification.type] || {
    bn: 'একটি আপডেট পাঠিয়েছেন।',
    en: 'sent you an update.',
  };
  const body = typeof notification.body === 'string' ? notification.body.trim() : '';
  // bodyBn/bodyEn, when a backend provides them, are complete
  // sentences (actor included) — flagged so the UI does not prepend
  // the actor label a second time.
  const hasLocalizedBody = Boolean(notification.bodyBn || notification.bodyEn);
  const snippet =
    !hasLocalizedBody &&
    SNIPPET_TYPES.has(notification.type) &&
    body &&
    !body.includes(' / ')
      ? body
      : '';
  const groupCount = Math.max(
    1,
    Number(
      notification.actorCount ??
        notification.groupCount ??
        notification.count ??
        notification.totalCount ??
        actors.length
    ) || 1
  );
  return {
    id: idOf(notification),
    type: notification.type || 'announcement',
    actorId: actor.id,
    // Empty when the actor was not populated (socket insert); the
    // store refetch-merges to fill it in. Title is a last resort so
    // the row never renders blank.
    actorName: actor.name || actors[0]?.name || '',
    actorUsername: actor.username || actors[0]?.username || '',
    actorAvatarUrl: actor.avatarUrl || actors[0]?.avatarUrl || '',
    actors,
    groupKey:
      notification.groupKey ||
      notification.aggregationKey ||
      (groupCount > 1 ? notification.groupId || '' : ''),
    groupCount,
    eventCount: Math.max(1, Number(notification.eventCount) || 1),
    title: notification.title || '',
    textBn: notification.bodyBn || fallback.bn,
    textEn: notification.bodyEn || fallback.en,
    textIsComplete: hasLocalizedBody,
    snippet,
    link: notification.link || notification.url || '',
    // Grouped rows sort/display by their latest event, not creation.
    createdAt: notification.lastEventAt || notification.createdAt,
    updatedAt: notification.updatedAt || null,
    readAt: notification.readAt || null,
    isRead: Boolean(notification.isRead ?? notification.read),
    followState: notification.followState || null,
  };
}

export function normalizeCategory(category) {
  if (!category) return null;
  return {
    id: idOf(category),
    slug: category.slug || '',
    nameBn: category.nameBn || '',
    nameEn: category.nameEn || '',
    order: category.order ?? 0,
    active: category.isActive !== false,
    isActive: category.isActive !== false,
    postsCount: category.postsCount ?? null,
  };
}

function formatBytes(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function normalizeMessage(message, currentUserId = '') {
  if (!message) return null;
  const sender = authorOf(message.senderId);
  const attachmentDoc =
    message.attachmentId && typeof message.attachmentId === 'object'
      ? message.attachmentId
      : null;
  return {
    id: idOf(message),
    conversationId: idOf(message.conversationId),
    senderId: sender.id || idOf(message.senderId),
    senderName: sender.fullName,
    senderUsername: sender.username,
    senderAvatarUrl: sender.avatarUrl || '',
    type: message.deletedForAllAt ? 'text' : message.type || 'text',
    content: message.deletedForAllAt ? '' : message.content || '',
    deletedForAll: Boolean(message.deletedForAllAt),
    replyTo: message.replyToMessageId && typeof message.replyToMessageId === 'object'
      ? {
          id: idOf(message.replyToMessageId),
          senderName: authorOf(message.replyToMessageId.senderId).fullName || '',
          content: message.replyToMessageId.deletedForAllAt
            ? ''
            : message.replyToMessageId.content || `[${message.replyToMessageId.type || 'message'}]`,
        }
      : message.replyToMessageId
        ? { id: idOf(message.replyToMessageId), senderName: '', content: '' }
        : null,
    attachment: attachmentDoc
      ? {
          id: idOf(attachmentDoc),
          storageFileId: attachmentDoc.storageFileId
            ? idOf(attachmentDoc.storageFileId)
            : '',
          name: attachmentDoc.fileName || 'attachment',
          sizeLabel: formatBytes(attachmentDoc.sizeBytes),
          mimeType: attachmentDoc.mimeType || '',
          durationSeconds: attachmentDoc.durationSeconds || 0,
          fileDeleted: Boolean(attachmentDoc.fileDeletedAt),
          durationLabel: attachmentDoc.durationSeconds
            ? `${Math.floor(attachmentDoc.durationSeconds / 60)}:${String(
                attachmentDoc.durationSeconds % 60
              ).padStart(2, '0')}`
            : '',
          provider: 'google_drive',
          privacyStatus: 'private_authorized',
          // No permanent public URL exists; access goes through
          // GET /storage/files/:id/access on demand.
          previewUrl: '',
        }
      : null,
    createdAt: message.createdAt,
    edited: Boolean(message.editedAt),
    forwarded: Boolean(
      message.forwarded || message.forwardedFromMessageId || message.forwardedFrom
    ),
    status: message.status || 'sent',
    isMine: currentUserId ? String(sender.id || message.senderId) === String(currentUserId) : false,
    reactions: (message.reactions || []).map((r) => ({
      emoji: r.emoji,
      by: r.by || idOf(r.userId),
    })),
  };
}

export function normalizeConversation(conversation, { currentUserId = '', participants = null } = {}) {
  if (!conversation) return null;
  const membership = conversation.membership || {};
  const members = (participants || conversation.participants || conversation.members || []).map((p) => {
    const user = authorOf(p.userId || p.user || p);
    return {
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      avatarUrl: user.avatarUrl,
      role: p.role || 'member',
      online: Boolean(p.online),
      lastSeen: p.userId?.lastSeenAt || null,
    };
  });
  const other =
    conversation.type === 'private'
      ? members.find((m) => String(m.id) !== String(currentUserId)) || null
      : null;
  return {
    id: idOf(conversation),
    type: conversation.type,
    name: conversation.name || '',
    description: conversation.description || '',
    announcement: conversation.announcement || '',
    avatarUrl: conversation.avatarUrl || '',
    // Undefined (not false) when a thinner payload omits it, so a
    // merge never wipes a known only-admins restriction.
    onlyAdminsCanSend:
      conversation.onlyAdminsCanSend != null
        ? Boolean(conversation.onlyAdminsCanSend)
        : undefined,
    myRole:
      conversation.myRole ?? conversation.viewerRole ?? membership.role ?? undefined,
    viewerRole:
      conversation.viewerRole ?? conversation.myRole ?? membership.role ?? undefined,
    canSend: typeof conversation.canSend === 'boolean' ? conversation.canSend : undefined,
    isGroupAdmin:
      typeof conversation.isGroupAdmin === 'boolean'
        ? conversation.isGroupAdmin
        : typeof conversation.isAdmin === 'boolean'
          ? conversation.isAdmin
          : undefined,
    inviteEnabled: conversation.inviteEnabled !== false,
    participant: other
      ? {
          id: other.id,
          fullName: other.fullName,
          username: other.username,
          avatarUrl: other.avatarUrl,
          online: other.online,
          lastSeen: other.lastSeen,
        }
      : conversation.participant || null,
    members,
    isPinned: Boolean(membership.isPinned),
    isMuted: Boolean(membership.isMuted),
    isArchived: Boolean(membership.isArchived),
    unreadCount: membership.unreadCount || 0,
    // Captured when the chat is opened (before unreadCount is zeroed)
    // so the "New messages" divider can be placed. Seeded from the
    // list payload for the initially displayed conversation.
    initialUnreadCount: membership.unreadCount || 0,
    initialUnreadAnchorId: null,
    typing: false,
    typingUserName: '',
    typingUsers: [],
    lastMessagePreview: conversation.lastMessagePreview || '',
    lastMessageAt: conversation.lastMessageAt || conversation.updatedAt || null,
    messages: conversation.messages || [],
  };
}

export function normalizeAdminMember(member) {
  const user = normalizeUser(member);
  if (!user) return null;
  return {
    ...user,
    joinedAt: member.createdAt || null,
    postsCount: member.stats?.postsCount || 0,
    commentsCount: member.stats?.commentsCount || 0,
    // Backend admin member payload has no Drive-connection flag.
    driveConnected: null,
  };
}

export function normalizeAdminComment(comment) {
  if (!comment) return null;
  const author = authorOf(comment.authorId);
  const post =
    comment.postId && typeof comment.postId === 'object' ? comment.postId : null;
  return {
    id: idOf(comment),
    authorName: author.fullName,
    authorUsername: author.username,
    postId: post ? idOf(post) : idOf(comment.postId),
    postTitle: post ? (post.content || '').slice(0, 80) : '',
    content: comment.deletedAt ? '' : comment.content || '',
    createdAt: comment.createdAt,
    flagged: false,
    removed: Boolean(comment.deletedAt),
  };
}

export function normalizeReport(report) {
  if (!report) return null;
  const reporter = authorOf(report.reporterId);
  return {
    id: idOf(report),
    targetType: report.targetType,
    targetId: idOf(report.targetId),
    targetSummary: report.details || `${report.targetType} · ${idOf(report.targetId)}`,
    reportedBy: reporter.username || reporter.fullName,
    reason: report.reason,
    details: report.details || '',
    // Backend statuses: open | reviewing | resolved | dismissed.
    status: report.status,
    moderatorNote: report.resolutionNote || '',
    createdAt: report.createdAt,
  };
}

export function normalizeAnnouncement(announcement) {
  if (!announcement) return null;
  return {
    id: idOf(announcement),
    title: announcement.titleBn || '',
    titleEn: announcement.titleEn || '',
    body: announcement.bodyBn || '',
    bodyEn: announcement.bodyEn || '',
    pinned: Boolean(announcement.isPinned),
    status: announcement.status || 'draft',
    scheduledFor: announcement.scheduledAt || announcement.publishedAt || null,
    expiresAt: announcement.expiresAt || null,
    createdAt: announcement.createdAt,
  };
}

export function normalizeAuditLog(log) {
  if (!log) return null;
  const actor = authorOf(log.actorId);
  return {
    id: idOf(log),
    actor: actor.username || actor.fullName,
    role: log.actorRole || actor.role || '',
    action: log.action,
    target: `${log.targetType || ''}${log.targetId ? ` · ${idOf(log.targetId)}` : ''}`,
    metadata: log.metadata || {},
    createdAt: log.createdAt,
  };
}

export function normalizeModerationAction(action) {
  if (!action) return null;
  const actor = authorOf(action.actorId);
  return {
    id: idOf(action),
    action: action.action,
    target: `${action.targetType || ''} · ${idOf(action.targetId)}`,
    targetType: action.targetType,
    targetId: idOf(action.targetId),
    actor: actor.username || actor.fullName,
    reason: action.reason || '',
    duration: '',
    createdAt: action.createdAt,
  };
}

export function normalizeStorageStatus(status) {
  if (!status) return null;
  const usedBytes = status.quotaUsedBytes ?? null;
  const limitBytes = status.quotaLimitBytes ?? null;
  return {
    provider: status.provider || 'google_drive',
    connected: Boolean(status.connected),
    status: status.status || 'disconnected',
    // Backend status payload does not include the account email hint.
    accountEmailHint: status.accountEmailHint || '',
    scope: status.scope || 'drive.file',
    lastSyncAt: status.lastCheckedAt || null,
    quotaUsedBytes: usedBytes,
    quotaLimitBytes: limitBytes,
    quotaTotalGB: limitBytes ? Math.round((limitBytes / (1024 * 1024 * 1024)) * 10) / 10 : null,
    quotaUsedMB: usedBytes != null ? Math.round(usedBytes / (1024 * 1024)) : null,
    // Per-type breakdown is not provided by the backend.
    breakdownMB: null,
  };
}

async function get(path, params, { signal } = {}) {
  const { data } = await apiClient.get(path, { params, signal });
  return data;
}
async function post(path, body) {
  const { data } = await apiClient.post(path, body);
  return data;
}
async function patch(path, body) {
  const { data } = await apiClient.patch(path, body);
  return data;
}
async function del(path, params, body) {
  const { data } = await apiClient.delete(path, {
    params,
    ...(body ? { data: body } : {}),
  });
  return data;
}

/**
 * Defensive list normalizer. Legacy shape: { items, page, limit, total,
 * hasMore }. Cursor contract: { posts|data, nextCursor, hasMore } (also
 * comments/reactions keys). All collapse to { items, nextCursor, hasMore }.
 */
function pageOf(data, normalize) {
  const raw = Array.isArray(data)
    ? data
    : data?.items || data?.posts || data?.data || data?.comments || data?.reactions ||
      data?.users || data?.followers || data?.following || [];
  const list = Array.isArray(raw) ? raw : [];
  const nextCursor =
    (!Array.isArray(data) &&
      (data?.nextCursor ??
        data?.cursor ??
        data?.pagination?.nextCursor ??
        data?.meta?.nextCursor)) ||
    null;
  const unreadCount = data?.unreadCount ?? data?.meta?.unreadCount;
  // Page-based contract: { items, meta: { page, limit, total, hasMore } }
  // (hasMore may also be top-level). Cursor lists keep nextCursor.
  const metaIn = (!Array.isArray(data) && (data?.meta || data?.pagination)) || {};
  const page = data?.page || metaIn.page || 1;
  const limit = data?.limit || metaIn.limit || list.length;
  const total = data?.total ?? metaIn.total ?? list.length;
  const hasMore =
    data?.hasMore != null
      ? Boolean(data.hasMore)
      : metaIn.hasMore != null
        ? Boolean(metaIn.hasMore)
        : Boolean(nextCursor) || total > page * limit;
  return {
    items: list.map(normalize).filter(Boolean),
    page,
    limit,
    total,
    hasMore,
    meta: { page, limit, total, hasMore },
    nextCursor,
    ...(unreadCount != null ? { unreadCount } : {}),
  };
}

/* ---------------- Auth ---------------- */
export const authApi = {
  async me() {
    const data = await get('/auth/me');
    return normalizeUser(data.user);
  },
  async login({ email, password }) {
    const data = await post('/auth/login', { email, password });
    setAuthTokens(data);
    return normalizeUser(data.user);
  },
  async register({ fullName, email, password, acceptGuidelines }) {
    const data = await post('/auth/register', {
      fullName,
      email,
      password,
      acceptGuidelines: Boolean(acceptGuidelines),
    });
    setAuthTokens(data);
    return normalizeUser(data.user);
  },
  // GIS returns a `credential`; backend validator expects { idToken }.
  async google(credential) {
    const data = await post('/auth/google', { idToken: credential });
    setAuthTokens(data);
    return { user: normalizeUser(data.user), isNewUser: Boolean(data.isNewUser) };
  },
  // Android app sign-in handoff: website mints a one-time code after a
  // browser Google sign-in; the app exchanges it with its PKCE verifier.
  async createAppCode(codeChallenge) {
    return post('/auth/app-code', { codeChallenge });
  },
  async exchangeAppCode(code, codeVerifier) {
    const data = await post('/auth/app-code/exchange', { code, codeVerifier });
    setAuthTokens(data);
    return { user: normalizeUser(data.user) };
  },
  async facebook(accessToken) {
    const data = await post('/auth/facebook', { accessToken });
    setAuthTokens(data);
    return { user: normalizeUser(data.user), isNewUser: Boolean(data.isNewUser) };
  },
  // OAuth dialog redirect flow: backend exchanges the code with the app secret.
  async facebookCode(code, redirectUri) {
    const data = await post('/auth/facebook/code', { code, redirectUri });
    setAuthTokens(data);
    return { user: normalizeUser(data.user), isNewUser: Boolean(data.isNewUser) };
  },
  async refresh() {
    const data = await post('/auth/refresh', { refreshToken: getRefreshToken() || undefined });
    setAuthTokens(data);
    return normalizeUser(data.user);
  },
  async sessions() {
    // Send stored refresh token as header so backend can mark isCurrent
    // even when mobile browser blocks the cross-site cookie.
    const refreshToken = getRefreshToken();
    const { data } = await apiClient.get('/auth/sessions', {
      headers: refreshToken ? { 'X-Refresh-Token': refreshToken } : {},
    });
    return data.sessions || [];
  },
  async logoutAll() {
    try {
      return await post('/auth/logout-all', {});
    } finally {
      clearAuthTokens();
    }
  },
  async logout() {
    try {
      return await post('/auth/logout', { refreshToken: getRefreshToken() || undefined });
    } finally {
      clearAuthTokens();
    }
  },
  /** Generic response either way (no account enumeration). */
  async forgotPassword(email) {
    return post('/auth/forgot-password', { email });
  },
  async resetPassword(token, password) {
    try {
      return await post('/auth/reset-password', { token, password });
    } finally {
      clearAuthTokens();
    }
  },
  /** Revokes every session server-side; sign in again afterwards. */
  async changePassword(currentPassword, newPassword) {
    try {
      return await post('/auth/change-password', { currentPassword, newPassword });
    } finally {
      clearAuthTokens();
    }
  },
  async deleteAccount({ password = '' } = {}) {
    try {
      return await del('/auth/account', undefined, {
        confirm: 'DELETE',
        ...(password ? { password } : {}),
      });
    } finally {
      clearAuthTokens();
    }
  },
};

/* ---------------- Users ---------------- */
export const usersApi = {
  async list(params = {}) {
    return pageOf(await get('/users', params), normalizeUser);
  },
  async getProfile(idOrUsername) {
    const data = await get(`/users/${encodeURIComponent(idOrUsername)}`);
    return normalizeUser(data.user);
  },
  /**
   * GET /users/:id/comments — a member's comments for the profile
   * Comments tab. Cursor contract like the other lists:
   * { items, nextCursor, hasMore } (pageOf also tolerates
   * { comments } / page-based shapes).
   */
  async listComments(id, params = {}, options = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(
      await get(`/users/${encodeURIComponent(id)}/comments`, clean, options),
      normalizeComment
    );
  },
  async updateProfile(updates) {
    const data = await patch('/users/profile', updates);
    return normalizeUser(data.user);
  },
  async updateSettings(privacy) {
    const data = await patch('/users/settings', privacy);
    return data.privacy;
  },
  /**
   * GET /users/reading-partners?tab&genre&interest&location&page&limit
   * -> { items, meta, page, limit, total, hasMore, myInterests,
   *      myGenres, myLocation }.
   * Older backends ignore the params and send no pagination meta:
   * hasMore then falls back to "a full page came back", and
   * myInterests/myGenres stay null (unknown) instead of [] so the UI
   * never claims the member has no interests when it cannot know.
   */
  async listReadingPartners(params = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const data = await get('/users/reading-partners', clean);
    const paged = pageOf(data, normalizeUser);
    const hasMeta =
      data?.hasMore != null || data?.meta != null || data?.pagination != null ||
      data?.total != null || data?.nextCursor != null;
    const hasMore = hasMeta
      ? paged.hasMore
      : clean.limit
        ? paged.items.length >= clean.limit
        : false;
    return {
      ...paged,
      hasMore,
      meta: { ...paged.meta, hasMore },
      myInterests: Array.isArray(data?.myInterests) ? data.myInterests : null,
      myGenres: Array.isArray(data?.myGenres) ? data.myGenres : null,
      myLocation: data?.myLocation || '',
    };
  },
  async toggleFollow(id) {
    return post(`/users/${id}/follow`);
  },
  async toggleBlock(id) {
    return post(`/users/${id}/block`);
  },
  /**
   * GET /users/check-username?username= -> { available } (tolerates
   * { isAvailable } / { exists } / { taken }). Returns true/false, or
   * null when the response carries no verdict.
   */
  async checkUsername(username, options = {}) {
    const data = await get('/users/check-username', { username }, options);
    if (data?.available != null) return Boolean(data.available);
    if (data?.isAvailable != null) return Boolean(data.isAvailable);
    if (data?.exists != null) return !data.exists;
    if (data?.taken != null) return !data.taken;
    return null;
  },
  /**
   * POST /users/profile/media (multipart: file + kind=avatar|cover).
   * Response may be { avatarUrl, coverUrl }, { url, kind }, or wrap
   * either in { media } / { user }. Returns { avatarUrl?, coverUrl? }.
   */
  async uploadProfileMedia(kind, file, onProgress) {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    const { data } = await apiClient.post('/users/profile/media', form, {
      timeout: 60000,
      onUploadProgress: (event) => {
        if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
      },
    });
    const body = data?.media || data?.user || data || {};
    const out = {};
    if (body.avatarUrl) out.avatarUrl = body.avatarUrl;
    if (body.coverUrl) out.coverUrl = body.coverUrl;
    if (body.url) out[body.kind === 'cover' || kind === 'cover' ? 'coverUrl' : 'avatarUrl'] = body.url;
    if (!out.avatarUrl && !out.coverUrl) {
      throw { status: 502, message: 'Upload succeeded but no image URL was returned.' };
    }
    return out;
  },
  /** GET /users/:id/followers|following -> pageOf(normalizeUser). */
  async listFollowers(id, params = {}, options = {}) {
    return pageOf(
      await get(`/users/${encodeURIComponent(id)}/followers`, params, options),
      normalizeFollowRow
    );
  },
  async listFollowing(id, params = {}, options = {}) {
    return pageOf(
      await get(`/users/${encodeURIComponent(id)}/following`, params, options),
      normalizeFollowRow
    );
  },
  /** GET /users/:id/reading-lists — that member's shelves (privacy/block aware server-side). */
  async listReadingLists(id, params = {}, options = {}, ownerUsername = '') {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(
      await get(`/users/${encodeURIComponent(id)}/reading-lists`, clean, options),
      (item) => normalizeReadingItem(item, ownerUsername)
    );
  },
  /** GET /users/:id/reviews — that author's reviews, cursor paged. */
  async listReviews(id, params = {}, options = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(
      await get(`/users/${encodeURIComponent(id)}/reviews`, clean, options),
      normalizeReview
    );
  },
};

/** Follow rows may be bare users or { followerId|followingId|user: {...} }. */
function normalizeFollowRow(row) {
  if (!row) return null;
  const user =
    row.user && typeof row.user === 'object'
      ? row.user
      : row.followerId && typeof row.followerId === 'object'
        ? row.followerId
        : row.followingId && typeof row.followingId === 'object'
          ? row.followingId
          : row;
  return normalizeUser(user);
}

/* ---------------- Posts & comments ---------------- */

/**
 * Media payload for POST/PATCH /posts. Normalized posts carry
 * width/height: null when Cloudinary did not report dimensions, and
 * the backend validator (positive int, optional) rejects null — so
 * nullish/non-positive dimensions (and UI-only fields like id) are
 * omitted entirely instead of sent.
 */
function sanitizeMediaPayload(media) {
  if (!Array.isArray(media)) return media;
  return media
    .filter((m) => m && m.url && m.publicId)
    .map((m) => {
      const out = { url: m.url, publicId: m.publicId, alt: m.alt || '' };
      if (m.mimeType) out.mimeType = m.mimeType;
      const sizeBytes = Number(m.sizeBytes);
      if (Number.isFinite(sizeBytes) && sizeBytes > 0) out.sizeBytes = Math.round(sizeBytes);
      const width = Number(m.width);
      if (Number.isFinite(width) && width > 0) out.width = Math.round(width);
      const height = Number(m.height);
      if (Number.isFinite(height) && height > 0) out.height = Math.round(height);
      return out;
    });
}

export const postsApi = {
  /**
   * Cursor feed: params { cursor, limit, feed, postType, category,
   * authorId }. Returns { items, nextCursor, hasMore } regardless of
   * whether the backend keys the list as items/posts/data.
   */
  async list(params = {}, options = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(await get('/posts', clean, options), normalizePost);
  },
  async listDrafts(params = {}, options = {}) {
    return postsApi.list({ feed: 'drafts', limit: 50, ...params }, options);
  },
  async getById(id) {
    const data = await get(`/posts/${id}`);
    return normalizePost(data.post);
  },
  async create(payload) {
    const { media, ...rest } = payload || {};
    const data = await post('/posts', {
      ...rest,
      ...(media?.length ? { media: sanitizeMediaPayload(media) } : {}),
    });
    return normalizePost(data.post);
  },
  /** Feed post photos -> Cloudinary via backend. Returns [{url, publicId, ...}]. */
  async uploadMedia(files, onProgress) {
    const form = new FormData();
    files.forEach((file) => form.append('images', file));
    const { data } = await apiClient.post('/posts/media', form, {
      timeout: 60000,
      onUploadProgress: (event) => {
        if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
      },
    });
    return data.media || [];
  },
  async update(id, updates) {
    const { media, ...rest } = updates || {};
    const body = Object.fromEntries(
      Object.entries(rest).filter(([, v]) => v !== undefined)
    );
    // media: [] is meaningful (clear attachments) if/when the backend
    // accepts it; undefined means "leave media alone".
    if (media !== undefined) body.media = sanitizeMediaPayload(media || []);
    const data = await patch(`/posts/${id}`, body);
    return normalizePost(data.post);
  },
  async remove(id) {
    return del(`/posts/${id}`);
  },
  async togglePin(id) {
    return post(`/posts/${id}/pin`);
  },
  async toggleReaction(id, type) {
    return post(`/posts/${id}/reactions`, { type });
  },
  /** GET /posts/:id/reactions -> { items: [{id,type,user}], nextCursor, hasMore } */
  async listReactions(id, params = {}, options = {}) {
    return pageOf(await get(`/posts/${id}/reactions`, params, options), normalizeReactor);
  },
  /** POST /posts/:id/share -> { shareCount } (or { post }); normalized here. */
  async share(id) {
    const data = await post(`/posts/${id}/share`);
    return {
      shareCount: data?.shareCount ?? data?.post?.shareCount ?? null,
      post: data?.post ? normalizePost(data.post) : null,
    };
  },
  async toggleBookmark(id) {
    return post(`/posts/${id}/bookmark`);
  },
  async listComments(postId, params = {}, options = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(await get(`/posts/${postId}/comments`, clean, options), normalizeComment);
  },
  async createComment(postId, content) {
    const data = await post(`/posts/${postId}/comments`, { content });
    return normalizeComment(data.comment);
  },
};

export const commentsApi = {
  async update(id, content) {
    const data = await patch(`/comments/${id}`, { content });
    return normalizeComment(data.comment);
  },
  async remove(id) {
    return del(`/comments/${id}`);
  },
  async createReply(id, content) {
    const data = await post(`/comments/${id}/replies`, { content });
    return normalizeComment(data.reply);
  },
  async toggleReaction(id, type = 'like') {
    return post(`/comments/${id}/reactions`, { type });
  },
};

/* ---------------- Reviews / reading lists / categories / challenges ---------------- */
export const reviewsApi = {
  async list(params = {}) {
    return pageOf(await get('/reviews', params), normalizeReview);
  },
  async create(payload) {
    const data = await post('/reviews', payload);
    return normalizeReview(data.review);
  },
  /** POST /reviews/cover (multipart) -> { coverUrl, coverPublicId } */
  async uploadCover(file) {
    const form = new FormData();
    form.append('file', file);
    const { data } = await apiClient.post('/reviews/cover', form, { timeout: 60000 });
    return { coverUrl: data.coverUrl || '', coverPublicId: data.coverPublicId || '' };
  },
  async remove(id) {
    return del(`/reviews/${id}`);
  },
};

export const readingListsApi = {
  async mine(ownerUsername = '') {
    const data = await get('/reading-lists/me');
    return (data.items || []).map((item) => normalizeReadingItem(item, ownerUsername));
  },
  async add(payload, ownerUsername = '') {
    const data = await post('/reading-lists/items', payload);
    return normalizeReadingItem(data.item, ownerUsername);
  },
  async move(id, shelf, ownerUsername = '') {
    const data = await patch(`/reading-lists/items/${id}`, { shelf });
    return normalizeReadingItem(data.item, ownerUsername);
  },
  async remove(id) {
    return del(`/reading-lists/items/${id}`);
  },
};

export const categoriesApi = {
  async list() {
    const data = await get('/categories');
    return (data.items || []).map(normalizeCategory);
  },
};

export const challengesApi = {
  async list() {
    const data = await get('/challenges');
    return (data.items || []).map(normalizeChallenge);
  },
  async toggleJoin(id) {
    return post(`/challenges/${id}/join`);
  },
  async updateProgress(id, progress) {
    const data = await patch(`/challenges/${id}/progress`, { progress });
    return data.participation;
  },
};

/* ---------------- Search ---------------- */
export const searchApi = {
  async search(q, limit = 8) {
    const data = await get('/search', { q, limit });
    return {
      query: data.query || q,
      posts: (data.posts || []).map(normalizePost),
      members: (data.members || []).map(normalizeUser),
      reviews: (data.reviews || []).map(normalizeReview),
      categories: (data.categories || []).map(normalizeCategory),
    };
  },
};

/* ---------------- Messaging ---------------- */
export const conversationsApi = {
  async list(params = {}, currentUserId = '') {
    const data = await get('/conversations', params);
    return {
      items: (data.items || []).map((c) => normalizeConversation(c, { currentUserId })),
      page: data.page || 1,
      limit: data.limit || 20,
    };
  },
  /**
   * GET /conversations/mutual-members — members who follow the viewer
   * back (the only people a private chat / group invite may target).
   * Tolerates { items } / { members } / { users } / bare array.
   */
  async mutualMembers(params = {}) {
    const data = await get('/conversations/mutual-members', params);
    const raw = Array.isArray(data)
      ? data
      : data?.items || data?.members || data?.users || data?.data || [];
    return (Array.isArray(raw) ? raw : []).map(normalizeUser).filter(Boolean);
  },
  async createDirect(recipientId, currentUserId = '') {
    const data = await post('/conversations', { recipientId });
    return normalizeConversation(data.conversation, { currentUserId });
  },
  async detail(id, currentUserId = '') {
    const data = await get(`/conversations/${id}`);
    return normalizeConversation(data.conversation, {
      currentUserId,
      participants: data.participants || [],
    });
  },
  async updateFlags(id, flags) {
    const data = await patch(`/conversations/${id}/flags`, flags);
    return data.membership;
  },
  async listMessages(id, params = {}, currentUserId = '') {
    const data = await get(`/conversations/${id}/messages`, params);
    return pageOf(data, (m) => normalizeMessage(m, currentUserId));
  },
  async listAttachments(id, kind = 'media', currentUserId = '') {
    const data = await get(`/conversations/${id}/attachments`, { kind, limit: 60 });
    return (data.items || []).map((m) => normalizeMessage(m, currentUserId));
  },
  async sendMessage(id, payload, currentUserId = '') {
    const data = await post(`/conversations/${id}/messages`, payload);
    return normalizeMessage(data.message, currentUserId);
  },
  /** In-chat search. Backend route may not exist yet — callers fall
   *  back to searching already-loaded messages on any failure. */
  async searchMessages(id, q, currentUserId = '') {
    const data = await get(`/conversations/${id}/messages/search`, { q });
    const items = data.items || data.messages || data.results || [];
    return (Array.isArray(items) ? items : []).map((m) =>
      normalizeMessage(m, currentUserId)
    );
  },
  /** Forward a message into another (mutual) conversation. */
  async forwardMessage(id, messageId, targetConversationId, currentUserId = '') {
    const data = await post(
      `/messages/${messageId}/forward`,
      { conversationId: targetConversationId }
    );
    return data.message ? normalizeMessage(data.message, currentUserId) : null;
  },
  /** Promote/demote a group member: role is 'admin' | 'member'. */
  async updateMemberRole(id, userId, role) {
    return patch(`/groups/${id}/members/${userId}/role`, { role });
  },
};

export const messagesApi = {
  async edit(id, content, currentUserId = '') {
    const data = await patch(`/messages/${id}`, { content });
    return normalizeMessage(data.message, currentUserId);
  },
  async remove(id, { forEveryone = false } = {}) {
    return del(`/messages/${id}`, forEveryone ? { scope: 'all' } : undefined);
  },
  async toggleReaction(id, emoji) {
    return post(`/messages/${id}/reactions`, { emoji });
  },
  async unreadCount() {
    try {
      const data = await get('/notifications/unread-count');
      return unreadCountOf(data);
    } catch (error) {
      if (error?.status !== 404 && error?.status !== 405) throw error;
      const data = await get('/notifications/count');
      return unreadCountOf(data);
    }
  },
  async markRead(id) {
    return patch(`/messages/${id}/read`);
  },
};

export const groupsApi = {
  async create(payload, currentUserId = '') {
    const data = await post('/groups', payload);
    return normalizeConversation(data.group, { currentUserId });
  },
  async update(id, updates, currentUserId = '') {
    const data = await patch(`/groups/${id}`, updates);
    return normalizeConversation(data.group, { currentUserId });
  },
  async addMembers(id, memberIds) {
    return post(`/groups/${id}/members`, { memberIds });
  },
  async removeMember(id, userId) {
    return del(`/groups/${id}/members/${userId}`);
  },
  /** PATCH /groups/:id/photo (multipart image, admin only) -> { group } */
  async updatePhoto(id, file, currentUserId = '') {
    const form = new FormData();
    form.append('photo', file);
    const { data } = await apiClient.patch(`/groups/${id}/photo`, form, {
      timeout: 60000,
    });
    return data?.group
      ? normalizeConversation(data.group, { currentUserId })
      : data;
  },
};

/* ---------------- Community groups ----------------
 * Facebook-style groups under /community-groups (distinct from the
 * Messenger group chats above, which live under /groups):
 * - POST   /community-groups { name, description, privacy, rules,
 *          postApproval } -> { group }
 * - GET    /community-groups?scope=mine|discover&q= -> { items }
 *          (also tolerates { groups } / { data } / bare array)
 * - GET    /community-groups/:slug -> { group } (private non-member
 *          gets a limited preview: no posts/members access)
 * - PATCH  /community-groups/:slug, DELETE /community-groups/:slug
 * - POST   /community-groups/:slug/join | /leave | /invite { userIds }
 * - GET    /community-groups/:slug/members -> { items } rows of
 *          { userId|user, role, status } (flat user rows tolerated)
 * - PATCH  /community-groups/:slug/members/:userId { role?, status? }
 * - DELETE /community-groups/:slug/members/:userId
 * - GET    /community-groups/:slug/posts -> { items } / { posts }
 * - POST   /community-groups/:slug/posts { content } (same primary
 *          field as POST /posts) -> { post }; a post created while
 *          postApproval is on may come back status:'pending'
 * - PATCH  /community-groups/:slug/posts/:postId/pin -> { post } /
 *          { isPinned }
 * Group rows carry viewer-relative myRole / myStatus / memberCount.
 * myStatus: 'active' | 'pending' | 'invited' | 'banned' | null.
 * myRole: 'admin' | 'moderator' | 'member' | null.
 */
export function normalizeCommunityGroup(group) {
  if (!group) return null;
  const owner = group.ownerId || group.createdBy || group.owner || null;
  const ownerId =
    owner && typeof owner === 'object' ? idOf(owner) : owner ? String(owner) : '';
  return {
    ...group,
    id: idOf(group),
    name: group.name || '',
    slug: group.slug || idOf(group),
    description: group.description || '',
    coverUrl: group.coverUrl || group.coverImageUrl || group.avatarUrl || '',
    privacy: group.privacy === 'private' ? 'private' : 'public',
    // Rules may be a free-text string or a list of strings.
    rules: group.rules ?? '',
    postApproval: Boolean(group.postApproval ?? group.requiresPostApproval),
    memberCount:
      group.memberCount ??
      group.membersCount ??
      (Array.isArray(group.members) ? group.members.length : 0),
    myRole:
      group.myRole || group.viewerRole || group.viewerGroupRole ||
      group.membership?.role || null,
    myStatus:
      group.myStatus || group.viewerStatus || group.viewerGroupStatus ||
      group.membership?.status || null,
    // Owner id is a bare string in the group payload; the populated
    // object form is kept separately when present.
    ownerId,
    owner: owner && typeof owner === 'object' ? authorOf(owner) : null,
    myNotificationSetting:
      group.myNotificationSetting || group.notificationSetting || null,
    createdAt: group.createdAt || null,
  };
}

/** One membership row; `id` is always the USER id (member actions key on it). */
export function normalizeCommunityGroupMember(row) {
  if (!row) return null;
  const rawUser =
    row.user && typeof row.user === 'object'
      ? row.user
      : row.userId && typeof row.userId === 'object'
        ? row.userId
        : row.member && typeof row.member === 'object'
          ? row.member
          : null;
  const user = rawUser ? normalizeUser(rawUser) : null;
  const userId = user?.id || idOf(row.userId) || idOf(row);
  if (!userId) return null;
  return {
    id: userId,
    membershipId: rawUser ? idOf(row) : '',
    user,
    fullName: user?.fullName || row.fullName || '',
    username: user?.username || row.username || '',
    avatarUrl: user?.avatarUrl || row.avatarUrl || '',
    role: row.role || 'member',
    status: row.status || 'active',
    // Only present on the viewer's own row.
    notificationSetting: row.notificationSetting || null,
    joinedAt: row.joinedAt || row.createdAt || null,
  };
}

export function normalizeCommunityGroupPost(post) {
  const normalized = normalizePost(post);
  if (!normalized) return null;
  const pinned = Boolean(post.isPinned ?? post.pinnedInGroup ?? post.pinned);
  return {
    ...normalized,
    isPinned: pinned,
    pinnedInGroup: pinned,
    status: post.status || 'published',
  };
}

function communityGroupOf(data) {
  return normalizeCommunityGroup(data?.group || data);
}

export const communityGroupsApi = {
  /** scope: 'mine' | 'discover'; q searches name/description. */
  async list({ scope = 'discover', q = '', page, limit } = {}) {
    const { items } = await communityGroupsApi.listPage({ scope, q, page, limit });
    return items;
  },
  /** Same list with pagination meta: { items, meta, page, limit, total, hasMore }. */
  async listPage({ scope = 'discover', q = '', page, limit } = {}) {
    const params = {
      scope,
      ...(q ? { q } : {}),
      ...(page ? { page } : {}),
      ...(limit ? { limit } : {}),
    };
    const data = await get('/community-groups', params);
    const raw = Array.isArray(data)
      ? data
      : data?.items || data?.groups || data?.data || [];
    const paged = pageOf(
      Array.isArray(data) ? { items: raw } : { ...data, items: raw },
      normalizeCommunityGroup
    );
    // No pagination meta at all: a full page back means there may be
    // more (the page dedupes, so a backend ignoring `page` cannot
    // loop Load More forever).
    const hasMeta =
      !Array.isArray(data) &&
      (data?.hasMore != null || data?.meta != null ||
        data?.pagination != null || data?.total != null ||
        data?.nextCursor != null);
    if (!hasMeta && limit && paged.items.length >= limit) {
      return { ...paged, hasMore: true, meta: { ...paged.meta, hasMore: true } };
    }
    return paged;
  },
  async create(payload) {
    const data = await post('/community-groups', payload);
    return communityGroupOf(data);
  },
  async getBySlug(slug) {
    const data = await get(`/community-groups/${encodeURIComponent(slug)}`);
    return communityGroupOf(data);
  },
  async update(slug, updates) {
    const data = await patch(`/community-groups/${encodeURIComponent(slug)}`, updates);
    return communityGroupOf(data);
  },
  async remove(slug) {
    return del(`/community-groups/${encodeURIComponent(slug)}`);
  },
  /** POST /community-groups/:slug/cover (multipart, owner/admin) -> { coverUrl, group } */
  async uploadCover(slug, file) {
    const form = new FormData();
    form.append('cover', file);
    const { data } = await apiClient.post(
      `/community-groups/${encodeURIComponent(slug)}/cover`,
      form,
      { timeout: 60000 }
    );
    return {
      coverUrl: data?.coverUrl || data?.group?.coverUrl || '',
      group: data?.group ? communityGroupOf(data) : null,
    };
  },
  /** Public group: joins immediately. Private: creates a join request. */
  async join(slug) {
    const data = await post(`/community-groups/${encodeURIComponent(slug)}/join`);
    return data?.group ? communityGroupOf(data) : data;
  },
  /** Invited member accepts their own invite. */
  async acceptInvite(slug) {
    const data = await post(`/community-groups/${encodeURIComponent(slug)}/accept-invite`);
    return data?.group ? communityGroupOf(data) : data;
  },
  async leave(slug) {
    const data = await post(`/community-groups/${encodeURIComponent(slug)}/leave`);
    return data?.group ? communityGroupOf(data) : data;
  },
  async invite(slug, userIds) {
    return post(`/community-groups/${encodeURIComponent(slug)}/invite`, { userIds });
  },
  /**
   * params: { status: 'active'|'pending'|'banned'|'invited', q, page, limit }
   * -> { items, meta: { page, limit, total, hasMore }, ... }.
   * Mods may fetch pending/banned; everyone else gets active only.
   */
  async listMembers(slug, params = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const data = await get(`/community-groups/${encodeURIComponent(slug)}/members`, clean);
    const raw = Array.isArray(data)
      ? data
      : data?.items || data?.members || data?.data || [];
    return pageOf(
      Array.isArray(data) ? { items: raw } : { ...data, items: raw },
      normalizeCommunityGroupMember
    );
  },
  /** Approve/reject/ban via { status }, promote/demote via { role }. */
  async updateMember(slug, userId, updates) {
    const data = await patch(
      `/community-groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}`,
      updates
    );
    return data?.member ? normalizeCommunityGroupMember(data.member) : data;
  },
  async removeMember(slug, userId) {
    return del(
      `/community-groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}`
    );
  },
  async listPosts(slug, params = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const data = await get(`/community-groups/${encodeURIComponent(slug)}/posts`, clean);
    return pageOf(data, normalizeCommunityGroupPost);
  },
  /**
   * payload: { content, postType?, category?, media?, mediaIds?, bookMeta? }
   * — same media shape as feed posts (upload via postsApi.uploadMedia).
   * May come back status:'pending' when post approval is on.
   */
  async createPost(slug, payload) {
    const { media, ...rest } =
      typeof payload === 'string' ? { content: payload } : payload || {};
    const data = await post(`/community-groups/${encodeURIComponent(slug)}/posts`, {
      ...rest,
      ...(media?.length ? { media: sanitizeMediaPayload(media) } : {}),
    });
    return normalizeCommunityGroupPost(data?.post || data);
  },
  /** Explicit desired state: sends { pinned } instead of blind-toggling. */
  async togglePinPost(slug, postId, pinned) {
    const data = await patch(
      `/community-groups/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/pin`,
      typeof pinned === 'boolean' ? { pinned } : undefined
    );
    const raw = data?.isPinned ?? data?.pinnedInGroup ?? data?.post?.isPinned ??
      data?.post?.pinnedInGroup ?? data?.post?.pinned ?? null;
    return {
      post: data?.post ? normalizeCommunityGroupPost(data.post) : null,
      isPinned: raw == null ? null : Boolean(raw),
      pinnedInGroup: raw == null ? null : Boolean(raw),
    };
  },
  /** Mod approves a pending group post -> { post } (published). */
  async approvePost(slug, postId) {
    const data = await post(
      `/community-groups/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/approve`
    );
    return data?.post ? normalizeCommunityGroupPost(data.post) : data;
  },
  /** Mod rejects (deletes) a pending group post. */
  async rejectPost(slug, postId) {
    return post(
      `/community-groups/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/reject`
    );
  },
  async reportGroup(slug, { reason, details = '' } = {}) {
    return post(`/community-groups/${encodeURIComponent(slug)}/report`, {
      reason,
      ...(details ? { details } : {}),
    });
  },
  async reportPost(slug, postId, { reason, details = '' } = {}) {
    return post(
      `/community-groups/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/report`,
      { reason, ...(details ? { details } : {}) }
    );
  },
  /** Owner-only: hand the group to an active member. */
  async transferOwnership(slug, userId) {
    const data = await post(
      `/community-groups/${encodeURIComponent(slug)}/transfer-ownership`,
      { userId }
    );
    return data?.group ? communityGroupOf(data) : data;
  },
  /** Own row only: 'all' | 'highlights' | 'off'. */
  async setNotificationSetting(slug, userId, notificationSetting) {
    return communityGroupsApi.updateMember(slug, userId, { notificationSetting });
  },
};

/* ---------------- Notifications ----------------
 * Assumed expanded contract (legacy backend keeps working for list /
 * mark-read / read-all / legacy prefs; the newer calls 404 there and
 * the store rolls its optimistic update back):
 * - GET    /notifications?limit&cursor|page&unreadOnly&type=a,b
 *          -> { items, nextCursor?, hasMore, unreadCount }
 * - PATCH  /notifications/:id/read    -> { notification, unreadCount? }
 * - PATCH  /notifications/:id/unread  -> { notification, unreadCount? }
 * - PATCH  /notifications/read-all    -> { markedAllRead, unreadCount? }
 * - DELETE /notifications/:id         -> { deleted, unreadCount? }
 * - DELETE /notifications/read        -> { cleared, scope:'read',
 *          deletedCount, unreadCount? } (fallback: /clear-read)
 * - GET/PATCH /notifications/preferences -> { preferences }
 */
function unreadCountOf(data) {
  const value = data?.unreadCount ?? data?.meta?.unreadCount;
  return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
}

export const notificationsApi = {
  async list(params = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(await get('/notifications', clean), normalizeNotification);
  },
  async unreadCount() {
    try {
      const data = await get('/notifications/unread-count');
      return unreadCountOf(data);
    } catch (error) {
      if (error?.status !== 404 && error?.status !== 405) throw error;
      const data = await get('/notifications/count');
      return unreadCountOf(data);
    }
  },
  async markRead(id) {
    const data = await patch(`/notifications/${id}/read`);
    return {
      notification: normalizeNotification(data.notification || data),
      unreadCount: unreadCountOf(data),
    };
  },
  async markUnread(id) {
    const data = await patch(`/notifications/${id}/unread`);
    return {
      notification: normalizeNotification(data.notification || data),
      unreadCount: unreadCountOf(data),
    };
  },
  async markAllRead() {
    const data = await patch('/notifications/read-all');
    return { ...data, unreadCount: unreadCountOf(data) };
  },
  async remove(id) {
    const data = await del(`/notifications/${id}`);
    return { ...(data || {}), unreadCount: unreadCountOf(data) };
  },
  async clearRead() {
    try {
      const data = await del('/notifications/read');
      return { ...(data || {}), unreadCount: unreadCountOf(data) };
    } catch (error) {
      if (error?.status !== 404 && error?.status !== 405) throw error;
      const data = await del('/notifications/clear-read');
      return { ...(data || {}), unreadCount: unreadCountOf(data) };
    }
  },
  async getPreferences() {
    const data = await get('/notifications/preferences');
    return normalizeNotificationPrefs(data.preferences || data);
  },
  async updatePreferences(patchBody) {
    try {
      const data = await patch('/notifications/preferences', patchBody);
      return normalizeNotificationPrefs(data.preferences || data);
    } catch (error) {
      // Strict validators may reject a canonical key the backend
      // named differently; retry once with the alias spellings.
      if (error?.status !== 400 && error?.status !== 422) throw error;
      const aliased = {};
      for (const [key, value] of Object.entries(patchBody)) {
        const aliases = prefAliasesFor(key);
        if (aliases.length === 0) aliased[key] = value;
        else for (const alias of aliases) aliased[alias] = value;
      }
      if (JSON.stringify(aliased) === JSON.stringify(patchBody)) throw error;
      const data = await patch('/notifications/preferences', aliased);
      return normalizeNotificationPrefs(data.preferences || data);
    }
  },
};

/* ---------------- Storage ---------------- */
export const storageApi = {
  async providers() {
    const data = await get('/storage/providers');
    return data.providers || [];
  },
  async googleConnectUrl() {
    return get('/storage/google/connect'); // { url, scope }
  },
  async googleStatus() {
    return normalizeStorageStatus(await get('/storage/google/status'));
  },
  async googleDisconnect() {
    return post('/storage/google/disconnect');
  },
  // Complete a Drive connect while signed in; the server requires the
  // OAuth state to belong to this same account (anti account-linking).
  async googleFinalize(code, state) {
    return post('/storage/google/finalize', { code, state });
  },
  /**
   * Direct browser -> Google Drive resumable upload. Our server only
   * issues the pre-authorized session URL; file bytes go straight to
   * Google, so Render bandwidth is not used for media at all.
   */
  async directUpload(file, conversationId, { onProgress, durationSeconds = null } = {}) {
    const { uploadUrl } = await post('/storage/files/direct/init', {
      conversationId,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    });
    const providerFileId = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = JSON.parse(xhr.responseText || '{}');
            if (data.id) return resolve(data.id);
          } catch { /* fall through */ }
          return reject(new Error('Google Drive upload did not return a file id.'));
        }
        reject(new Error(`Google Drive upload failed (${xhr.status}).`));
      };
      xhr.onerror = () => reject(new Error('Network error during Google Drive upload.'));
      xhr.send(file);
    });
    return post('/storage/files/direct/complete', {
      conversationId,
      providerFileId,
      ...(durationSeconds ? { durationSeconds } : {}),
    }); // { storageFile, attachmentId, sharingSummary }
  },
  async uploadFile(file, conversationId) {
    const form = new FormData();
    form.append('file', file);
    form.append('conversationId', conversationId);
    const { data } = await apiClient.post('/storage/files/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return data; // { storageFile, attachmentId, sharingSummary }
  },
  async fileAccess(id) {
    return get(`/storage/files/${id}/access`);
  },
  async deleteFile(id) {
    return del(`/storage/files/${id}`);
  },
  async autoClean() { return get('/storage/auto-clean'); },
  async updateAutoClean(mode) { return patch('/storage/auto-clean', { mode }); },
  async cleanNow() { return post('/storage/auto-clean/run'); },
};

/* ---------------- Reports (member) ---------------- */
export const reportsApi = {
  async create({ targetType, targetId, reason, details = '' }) {
    const data = await post('/reports', { targetType, targetId, reason, details });
    return normalizeReport(data.report);
  },
};

/* ---------------- Admin ---------------- */
export const adminApi = {
  async dashboard() {
    const data = await get('/admin/dashboard');
    return {
      stats: data.stats || {},
      queues: {
        pendingApprovals: (data.queues?.pendingApprovals || []).map(normalizeAdminMember),
        recentReports: (data.queues?.recentReports || []).map(normalizeReport),
      },
    };
  },
  async analytics(days = 30) {
    return get('/admin/analytics', { days });
  },
  async listMembers(params = {}) {
    return pageOf(await get('/admin/members', params), normalizeAdminMember);
  },
  async memberAction(id, action, reason = '') {
    // action: approve | suspend | restore | ban
    const data = await post(`/admin/members/${id}/${action}`, { reason });
    return normalizeAdminMember(data.member);
  },
  async changeMemberRole(id, role, reason = '') {
    const data = await patch(`/admin/members/${id}/role`, { role, reason });
    return normalizeAdminMember(data.member);
  },
  async listPosts(params = {}) {
    return pageOf(await get('/admin/posts', params), normalizePost);
  },
  async moderatePost(id, action, reason = '') {
    // action: remove | restore | pin | unpin
    const data = await post(`/admin/posts/${id}/${action}`, { reason });
    return normalizePost(data.post);
  },
  async listComments(params = {}) {
    return pageOf(await get('/admin/comments', params), normalizeAdminComment);
  },
  async moderateComment(id, action, reason = '') {
    const data = await post(`/admin/comments/${id}/${action}`, { reason });
    return normalizeAdminComment(data.comment);
  },
  async listReports(params = {}) {
    return pageOf(await get('/admin/reports', params), normalizeReport);
  },
  /** GET /admin/community-groups — incl. private/removed; params {page,limit,search,privacy,state} */
  async listCommunityGroups(params = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    return pageOf(await get('/admin/community-groups', clean), normalizeCommunityGroup);
  },
  async reviewReport(id, action, resolutionNote = '') {
    // action: resolve | dismiss
    const data = await post(`/admin/reports/${id}/${action}`, { resolutionNote });
    return normalizeReport(data.report);
  },
  async listCategories() {
    const data = await get('/admin/categories');
    return (data.items || []).map(normalizeCategory);
  },
  async createCategory(payload) {
    const data = await post('/admin/categories', payload);
    return normalizeCategory(data.category);
  },
  async updateCategory(id, updates) {
    const data = await patch(`/admin/categories/${id}`, updates);
    return normalizeCategory(data.category);
  },
  async toggleCategory(id) {
    const data = await post(`/admin/categories/${id}/toggle`);
    return normalizeCategory(data.category);
  },
  async reorderCategories(items) {
    const data = await post('/admin/categories/reorder', { items });
    return (data.items || []).map(normalizeCategory);
  },
  async deleteCategory(id) {
    return del(`/admin/categories/${id}`);
  },
  async listAnnouncements(params = {}) {
    return pageOf(await get('/admin/announcements', params), normalizeAnnouncement);
  },
  async createAnnouncement(payload) {
    const data = await post('/admin/announcements', payload);
    return normalizeAnnouncement(data.announcement);
  },
  async updateAnnouncement(id, updates) {
    const data = await patch(`/admin/announcements/${id}`, updates);
    return normalizeAnnouncement(data.announcement);
  },
  async toggleAnnouncementPin(id) {
    const data = await post(`/admin/announcements/${id}/pin`);
    return normalizeAnnouncement(data.announcement);
  },
  async deleteAnnouncement(id) {
    return del(`/admin/announcements/${id}`);
  },
  async getSettings() {
    const data = await get('/admin/settings');
    return data.settings;
  },
  async updateSettings(updates) {
    const data = await patch('/admin/settings', updates);
    return data.settings;
  },
  async listAuditLogs(params = {}) {
    return pageOf(await get('/admin/audit-logs', params), normalizeAuditLog);
  },
  async listModerationActions(params = {}) {
    return pageOf(await get('/admin/moderation-actions', params), normalizeModerationAction);
  },
};

export const queryKeys = {
  me: ['auth', 'me'],
  feed: (params = {}) => ['posts', 'feed', params],
  post: (id) => ['posts', id],
  postComments: (id) => ['posts', id, 'comments'],
  members: (params = {}) => ['users', params],
  profile: (idOrUsername) => ['users', 'profile', idOrUsername],
  reviews: (params = {}) => ['reviews', params],
  readingLists: ['reading-lists', 'me'],
  categories: ['categories'],
  challenges: ['challenges'],
  search: (q) => ['search', q],
  communityGroups: (scope, q = '') => ['community-groups', scope, q],
  communityGroup: (slug) => ['community-groups', slug],
  communityGroupPosts: (slug) => ['community-groups', slug, 'posts'],
  communityGroupMembers: (slug) => ['community-groups', slug, 'members'],
  conversations: ['conversations'],
  conversation: (id) => ['conversations', id],
  messages: (id) => ['conversations', id, 'messages'],
  notifications: ['notifications'],
  notificationPrefs: ['notifications', 'preferences'],
  storageStatus: ['storage', 'google', 'status'],
  storageProviders: ['storage', 'providers'],
  adminDashboard: ['admin', 'dashboard'],
  adminAnalytics: (days) => ['admin', 'analytics', days],
  adminMembers: (params = {}) => ['admin', 'members', params],
  adminPosts: (params = {}) => ['admin', 'posts', params],
  adminComments: (params = {}) => ['admin', 'comments', params],
  adminReports: (params = {}) => ['admin', 'reports', params],
  adminCommunityGroups: (params = {}) => ['admin', 'community-groups', params],
  adminCategories: ['admin', 'categories'],
  adminAnnouncements: ['admin', 'announcements'],
  adminSettings: ['admin', 'settings'],
  adminAuditLogs: (params = {}) => ['admin', 'audit-logs', params],
  adminModeration: (params = {}) => ['admin', 'moderation-actions', params],
};
