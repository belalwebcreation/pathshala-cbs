/**
 * Shared notification vocabulary for the page, the store and the API
 * layer: filter tabs, preference categories, display grouping and
 * relative-time formatting.
 *
 * Backend contract this is written against (all additions optional —
 * every helper degrades to the legacy shapes):
 * - GET /notifications?limit&cursor|page&unreadOnly=true&type=<one type>
 *     -> { items, nextCursor?, hasMore, unreadCount, page?, total? }
 * - Item may carry grouping fields: groupKey, groupCount, actors[]
 *     (populated users), readAt, updatedAt, bodyBn/bodyEn.
 * - Preferences may expand beyond the legacy five keys; unknown
 *     boolean keys returned by the server are rendered as extra rows.
 */

export const NOTIFICATION_PAGE_SIZE = 20;

/** Filter tabs. `types: null` = no type restriction. */
export const NOTIFICATION_FILTERS = [
  { key: 'all', types: null, labelBn: 'সবগুলো', labelEn: 'All' },
  { key: 'unread', types: null, unreadOnly: true, labelBn: 'অপঠিত', labelEn: 'Unread' },
  { key: 'reactions', types: ['reaction'], labelBn: 'রিঅ্যাকশন', labelEn: 'Reactions' },
  {
    key: 'comments',
    types: ['comment', 'reply'],
    labelBn: 'মন্তব্য',
    labelEn: 'Comments',
  },
  { key: 'mentions', types: ['mention'], labelBn: 'মেনশন', labelEn: 'Mentions' },
  {
    key: 'follows',
    types: ['follow', 'follow_back'],
    labelBn: 'ফলো',
    labelEn: 'Follows',
  },
  { key: 'messages', types: ['message'], labelBn: 'বার্তা', labelEn: 'Messages' },
  {
    key: 'groups',
    types: [
      'group_invite',
      'group_update',
      'community_group_join_request',
      'community_group_approved',
      'community_group_invite',
      'community_group_post',
    ],
    labelBn: 'গ্রুপ',
    labelEn: 'Groups',
  },
  {
    key: 'announcements',
    types: ['announcement'],
    labelBn: 'ঘোষণা',
    labelEn: 'Announcements',
  },
  {
    key: 'system',
    types: ['membership_approved', 'moderation'],
    labelBn: 'সিস্টেম',
    labelEn: 'System',
  },
];

export function notificationFilterDef(key) {
  return NOTIFICATION_FILTERS.find((f) => f.key === key) || NOTIFICATION_FILTERS[0];
}

/**
 * Local membership test. The server is asked to filter too, but older
 * backends ignore `type` — filtering locally keeps the tabs correct
 * either way (infinite scroll just pages further to fill the view).
 */
export function matchesNotificationFilter(item, filterKey) {
  const def = notificationFilterDef(filterKey);
  if (def.unreadOnly && item.isRead) return false;
  if (def.types && !def.types.includes(item.type)) return false;
  return true;
}

/** Query params for one page of a filter (cursor wins over page). */
export function notificationListParams(filterKey, { cursor = null, page = null } = {}) {
  const def = notificationFilterDef(filterKey);
  const params = { limit: NOTIFICATION_PAGE_SIZE };
  if (cursor) params.cursor = cursor;
  else if (page && page > 1) params.page = page;
  if (def.unreadOnly) params.unreadOnly = 'true';
  // The backend validates `type` as a single enum value; multi-type
  // tabs (comments+replies, follows, …) filter locally instead of
  // sending a comma list that would 400.
  if (def.types?.length === 1) params.type = def.types[0];
  return params;
}

/**
 * Preference catalog — every notification category. `aliases` are
 * plausible alternate key names an expanded backend might use; they
 * are folded into the canonical key on read and only sent if the
 * canonical key is rejected (see notificationsApi.updatePreferences).
 */
export const NOTIFICATION_PREF_CATALOG = [
  {
    key: 'inAppReactions',
    aliases: ['inAppReaction'],
    section: 'inApp',
    labelBn: 'রিঅ্যাকশন',
    labelEn: 'Reactions',
    descBn: 'কেউ আপনার পোস্টে রিঅ্যাক্ট করলে',
    descEn: 'When someone reacts to your post',
    defaultValue: true,
  },
  {
    key: 'inAppComments',
    aliases: ['inAppComment'],
    section: 'inApp',
    labelBn: 'মন্তব্য',
    labelEn: 'Comments',
    descBn: 'আপনার পোস্টে কেউ মন্তব্য করলে',
    descEn: 'When someone comments on your post',
    defaultValue: true,
  },
  {
    key: 'inAppReplies',
    aliases: ['inAppReply'],
    section: 'inApp',
    labelBn: 'রিপ্লাই',
    labelEn: 'Replies',
    descBn: 'আপনার মন্তব্যের উত্তর এলে',
    descEn: 'When someone replies to your comment',
    defaultValue: true,
  },
  {
    key: 'inAppMentions',
    aliases: ['inAppMention'],
    section: 'inApp',
    labelBn: 'মেনশন',
    labelEn: 'Mentions',
    descBn: 'কেউ মন্তব্যে আপনাকে @মেনশন করলে',
    descEn: 'When someone @mentions you in a comment',
    defaultValue: true,
  },
  {
    key: 'inAppFollows',
    aliases: ['inAppFollow', 'inAppFollowers', 'inAppFollowBack'],
    section: 'inApp',
    labelBn: 'ফলো ও নতুন বন্ধু',
    labelEn: 'Follows & new friends',
    descBn: 'নতুন ফলোয়ার এলে এবং follow-back-এ চ্যাট খুললে',
    descEn: 'New followers, and when a follow-back opens Messenger chat',
    defaultValue: true,
  },
  {
    key: 'inAppMessages',
    aliases: ['inAppMessage'],
    section: 'inApp',
    labelBn: 'ব্যক্তিগত বার্তা',
    labelEn: 'Private messages',
    descBn: 'Messenger-এ নতুন বার্তা এলে',
    descEn: 'When a new Messenger message arrives',
    defaultValue: true,
  },
  {
    key: 'inAppGroups',
    aliases: ['inAppGroup', 'inAppGroupUpdates', 'inAppGroupInvites'],
    section: 'inApp',
    labelBn: 'গ্রুপ আপডেট',
    labelEn: 'Group updates',
    descBn: 'গ্রুপে যোগ করা হলে বা গ্রুপে নতুন আপডেট এলে',
    descEn: 'Group invites and group activity updates',
    defaultValue: true,
  },
  {
    key: 'inAppAnnouncements',
    aliases: ['inAppAnnouncement'],
    section: 'inApp',
    labelBn: 'কমিউনিটি ঘোষণা',
    labelEn: 'Community announcements',
    descBn: 'পাঠশালা CBS-এর নতুন ঘোষণা প্রকাশিত হলে',
    descEn: 'When a new Pathshala CBS announcement is published',
    defaultValue: true,
  },
  {
    key: 'inAppMembership',
    aliases: ['inAppMembershipApproved', 'inAppAccount'],
    section: 'inApp',
    labelBn: 'সদস্যপদ ও অ্যাকাউন্ট',
    labelEn: 'Membership & account',
    descBn: 'সদস্যপদ অনুমোদনসহ অ্যাকাউন্ট সংক্রান্ত আপডেট',
    descEn: 'Membership approval and other account updates',
    defaultValue: true,
  },
  {
    key: 'inAppModeration',
    aliases: ['inAppModerationUpdates'],
    section: 'inApp',
    labelBn: 'মডারেশন আপডেট',
    labelEn: 'Moderation updates',
    descBn: 'আপনার কনটেন্ট সংক্রান্ত মডারেশন সিদ্ধান্ত',
    descEn: 'Moderation decisions about your content',
    defaultValue: true,
  },
  {
    key: 'emailDigest',
    aliases: ['emailNotifications', 'emailSummary'],
    section: 'email',
    labelBn: 'ইমেইল সারাংশ',
    labelEn: 'Email digest',
    descBn: 'গুরুত্বপূর্ণ নোটিফিকেশনের ইমেইল সারাংশ (ঐচ্ছিক)',
    descEn: 'An email summary of important notifications (optional)',
    defaultValue: false,
  },
];

export const DEFAULT_NOTIFICATION_PREFS = Object.fromEntries(
  NOTIFICATION_PREF_CATALOG.map((entry) => [entry.key, entry.defaultValue])
);

const PREF_ALIAS_TO_CANONICAL = new Map(
  NOTIFICATION_PREF_CATALOG.flatMap((entry) =>
    entry.aliases.map((alias) => [alias, entry.key])
  )
);

export function prefAliasesFor(key) {
  return NOTIFICATION_PREF_CATALOG.find((entry) => entry.key === key)?.aliases || [];
}

/**
 * Fold a server preferences object into canonical keys. Only keys
 * the server actually sent are returned (the store merges them over
 * its defaults / session values, so categories a legacy backend does
 * not know yet do not snap back). Unknown boolean keys are preserved
 * verbatim so the UI can render them as extra toggles; non-boolean
 * metadata (ids, timestamps) is dropped.
 */
export function normalizeNotificationPrefs(raw) {
  const prefs = {};
  if (!raw || typeof raw !== 'object') return prefs;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'boolean') continue;
    prefs[PREF_ALIAS_TO_CANONICAL.get(key) || key] = value;
  }
  return prefs;
}

/** Server keys the catalog does not know about (rendered as-is). */
export function extraPrefKeys(prefs) {
  const known = new Set(NOTIFICATION_PREF_CATALOG.map((entry) => entry.key));
  return Object.keys(prefs || {}).filter(
    (key) => !known.has(key) && typeof prefs[key] === 'boolean'
  );
}

export function humanizePrefKey(key) {
  return key
    .replace(/^(inApp|email|push)/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}

/* ---------------- Display grouping ---------------- */

// Types that read naturally as "A, B and N others …" against one link.
const GROUPABLE_TYPES = new Set(['reaction', 'comment', 'reply', 'mention']);

/**
 * Collapse the loaded list into display groups. Server-aggregated
 * items (groupKey / groupCount > 1) stay single rows; otherwise
 * same-type + same-link items merge client-side so a busy post does
 * not flood the list. Order follows first (newest) appearance.
 *
 * Group: { key, items, latest, actors, actorTotal, unreadCount,
 *          isRead, createdAt }
 */
export function groupNotifications(items) {
  const groups = [];
  const byKey = new Map();
  for (const item of items) {
    const serverGrouped = Boolean(item.groupKey) || (item.groupCount || 1) > 1;
    const key = item.groupKey
      ? `g:${item.groupKey}`
      : !serverGrouped && GROUPABLE_TYPES.has(item.type) && item.link
        ? `t:${item.type}:${item.link}`
        : `i:${item.id}`;
    let group = byKey.get(key);
    if (!group) {
      group = { key, items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups.map((group) => {
    const { items: members } = group;
    const latest = members[0];
    // Distinct actors across members (server actors[] included).
    const actors = [];
    const seenActors = new Set();
    for (const member of members) {
      const memberActors =
        member.actors?.length > 0
          ? member.actors
          : [{ id: member.actorId, name: member.actorName, avatarUrl: member.actorAvatarUrl }];
      for (const actor of memberActors) {
        const actorKey = actor.id || actor.name;
        if (!actorKey || seenActors.has(actorKey)) continue;
        seenActors.add(actorKey);
        actors.push(actor);
      }
    }
    // A server-aggregated row reports its true total even when only
    // the latest few actors are populated.
    const actorTotal = Math.max(
      actors.length,
      ...members.map((m) => m.groupCount || 1)
    );
    const unreadCount = members.filter((m) => !m.isRead).length;
    return {
      ...group,
      latest,
      actors,
      actorTotal,
      unreadCount,
      isRead: unreadCount === 0,
      createdAt: latest.createdAt,
    };
  });
}

/** "A", "A and B", "A, B and 3 others" (Bangla equivalents). */
export function actorLabel(group, isBangla) {
  const names = group.actors.map((a) => a.name).filter(Boolean);
  if (names.length === 0) return group.latest.actorName || '';
  const others = Math.max(0, group.actorTotal - Math.min(names.length, 2));
  if (group.actorTotal <= 1 || names.length === 1) {
    if (others > 0) {
      return isBangla
        ? `${names[0]} ও আরও ${others} জন`
        : `${names[0]} and ${others} other${others === 1 ? '' : 's'}`;
    }
    return names[0];
  }
  if (others === 0) {
    return isBangla ? `${names[0]} ও ${names[1]}` : `${names[0]} and ${names[1]}`;
  }
  return isBangla
    ? `${names[0]}, ${names[1]} ও আরও ${others} জন`
    : `${names[0]}, ${names[1]} and ${others} other${others === 1 ? '' : 's'}`;
}

/* ---------------- Relative time ---------------- */

/**
 * "এইমাত্র / ৫ মিনিট আগে / 2 hours ago / ৩ দিন আগে", falling back to
 * a medium date after 30 days. `now` is injectable so the page can
 * tick once a minute and keep labels honest.
 */
export function formatRelativeTime(dateInput, lang = 'bn', now = Date.now()) {
  if (!dateInput) return '';
  const time = new Date(dateInput).getTime();
  if (Number.isNaN(time)) return '';
  const diffMs = now - time;
  const isBangla = lang === 'bn';
  if (diffMs < 45 * 1000) return isBangla ? 'এইমাত্র' : 'Just now';
  const rtf = new Intl.RelativeTimeFormat(isBangla ? 'bn-BD' : 'en', {
    numeric: 'auto',
  });
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.round(diffMs / 3600000);
  if (hours < 24) return rtf.format(-hours, 'hour');
  const days = Math.round(diffMs / 86400000);
  if (days <= 30) return rtf.format(-days, 'day');
  return new Intl.DateTimeFormat(isBangla ? 'bn-BD' : 'en-US', {
    dateStyle: 'medium',
  }).format(new Date(time));
}

export function formatAbsoluteTime(dateInput, lang = 'bn') {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
