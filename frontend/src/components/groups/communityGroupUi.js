/** Shared labels/helpers for community groups (list + detail pages). */

export function privacyLabel(privacy, isBangla) {
  return privacy === 'private'
    ? isBangla
      ? 'প্রাইভেট গ্রুপ'
      : 'Private group'
    : isBangla
      ? 'পাবলিক গ্রুপ'
      : 'Public group';
}

export function roleLabel(role, isBangla) {
  if (role === 'owner') return isBangla ? 'গ্রুপ মালিক' : 'Group owner';
  if (role === 'admin') return isBangla ? 'অ্যাডমিন' : 'Admin';
  if (role === 'moderator') return isBangla ? 'মডারেটর' : 'Moderator';
  return isBangla ? 'সদস্য' : 'Member';
}

export function statusLabel(status, isBangla) {
  if (status === 'pending') return isBangla ? 'অনুরোধ পাঠানো হয়েছে' : 'Request sent';
  if (status === 'invited') return isBangla ? 'আমন্ত্রিত' : 'Invited';
  if (status === 'banned') return isBangla ? 'নিষিদ্ধ' : 'Banned';
  if (status === 'active') return isBangla ? 'সদস্য' : 'Joined';
  return '';
}

/** Rules arrive as free text or a list; always render as lines. */
export function rulesLines(rules) {
  if (Array.isArray(rules)) return rules.map((r) => String(r).trim()).filter(Boolean);
  if (typeof rules === 'string') {
    return rules
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return [];
}

// The creator's role is 'owner' (above admin); both count as admin/mod.
export const isGroupOwner = (group, userId) =>
  group?.myRole === 'owner' ||
  Boolean(userId && group?.ownerId && String(group.ownerId) === String(userId));
export const isGroupAdmin = (group) =>
  group?.myRole === 'owner' || group?.myRole === 'admin';
export const isGroupMod = (group) =>
  isGroupAdmin(group) || group?.myRole === 'moderator';
export const isActiveMember = (group) => group?.myStatus === 'active';

/* ------------------------------------------------------------------ */
/* Group-content permissions (posts/comments)                          */
/*                                                                     */
/* Payloads are read defensively: the backend may carry the viewer's */
/* group role / a canDelete flag / group info under several names,    */
/* and the group detail page can also pass the role as a prop.        */
/* Hierarchy: owner > admin > moderator > member. A moderator/admin   */
/* must never be offered delete on the owner's (or a higher/equal     */
/* ranked moderator's) content; the owner can delete anyone's.        */
/* ------------------------------------------------------------------ */

export const GROUP_ROLE_RANK = { member: 1, moderator: 2, admin: 3, owner: 4 };

export function normalizeGroupRole(role) {
  if (!role || typeof role !== 'string') return null;
  const value = role.trim().toLowerCase();
  if (value === 'mod') return 'moderator';
  if (value === 'creator') return 'owner';
  return GROUP_ROLE_RANK[value] ? value : null;
}

function firstGroupRole(...values) {
  for (const value of values) {
    const role = normalizeGroupRole(value);
    if (role) return role;
  }
  return null;
}

/**
 * Viewer's role in the group a post/comment belongs to.
 * An explicitly passed prop (including null = known non-member on the
 * group page) wins over payload fields.
 */
export function viewerGroupRoleOf(source, propRole) {
  if (propRole !== undefined) return normalizeGroupRole(propRole);
  if (!source) return null;
  const group = source.group || source.communityGroup || {};
  return firstGroupRole(
    source.viewerGroupRole,
    source.groupViewerRole,
    source.myGroupRole,
    source.viewerRole,
    source.myRole,
    group.viewerGroupRole,
    group.viewerRole,
    group.myRole,
    source.membership?.role,
    source.viewerMembership?.role,
    group.membership?.role
  );
}

/**
 * Author's role in that group, from payload fields, a member-role map
 * ({ userId: role } or Map) supplied by the group page, or the group
 * owner id. The author's site role (author.role) is NOT a group role
 * and is deliberately ignored.
 */
export function authorGroupRoleOf(item, { groupOwnerId, memberRoles } = {}) {
  if (!item) return null;
  const fromPayload = firstGroupRole(
    item.authorGroupRole,
    item.groupAuthorRole,
    item.authorRoleInGroup,
    item.author?.groupRole,
    item.author?.roleInGroup,
    item.author?.groupMemberRole
  );
  if (fromPayload) return fromPayload;
  const authorId = item.author?.id || item.authorId;
  if (authorId && memberRoles) {
    const mapped =
      memberRoles instanceof Map
        ? memberRoles.get(String(authorId))
        : memberRoles[String(authorId)];
    const role = normalizeGroupRole(mapped);
    if (role) return role;
  }
  const ownerId =
    groupOwnerId ||
    item.groupOwnerId ||
    item.group?.ownerId ||
    item.communityGroup?.ownerId;
  if (authorId && ownerId && String(authorId) === String(ownerId)) return 'owner';
  return null;
}

/**
 * May the viewer delete this group post/comment?
 * - The author always may (even after leaving / being banned — the
 *   author check is independent of membership).
 * - A backend canDelete flag is honoured, but never overrides the
 *   hierarchy guard (no deleting the owner's / higher-ranked content).
 * - Otherwise owner/admin/moderator may delete lower-ranked members'
 *   content; when the author's group role is unknown (older payloads)
 *   moderators+ are still offered delete, except on the owner's
 *   content, which authorGroupRoleOf identifies via the owner id.
 */
export function canDeleteGroupContent({ isAuthor, viewerRole, authorRole, canDeleteFlag }) {
  if (isAuthor) return true;
  const viewerRank = GROUP_ROLE_RANK[viewerRole] || 0;
  const authorRank = GROUP_ROLE_RANK[authorRole] || 0;
  if (authorRank > 0 && viewerRole !== 'owner' && authorRank >= viewerRank) {
    return false;
  }
  if (canDeleteFlag === true) return true;
  if (viewerRank < GROUP_ROLE_RANK.moderator) return false;
  return authorRank === 0 || viewerRank > authorRank || viewerRole === 'owner';
}

/** Group identity carried by a post, or null for a plain feed post. */
export function groupInfoOfPost(post) {
  if (!post) return null;
  const rawGroup =
    (post.group && typeof post.group === 'object' ? post.group : null) ||
    (post.communityGroup && typeof post.communityGroup === 'object'
      ? post.communityGroup
      : null) ||
    (post.groupId && typeof post.groupId === 'object' ? post.groupId : null) ||
    (post.communityGroupId && typeof post.communityGroupId === 'object'
      ? post.communityGroupId
      : null);
  const id =
    rawGroup?.id ||
    rawGroup?._id ||
    (typeof post.groupId === 'string' ? post.groupId : '') ||
    (typeof post.communityGroupId === 'string' ? post.communityGroupId : '') ||
    '';
  const slug = post.groupSlug || post.communityGroupSlug || rawGroup?.slug || '';
  const name = post.groupName || post.communityGroupName || rawGroup?.name || '';
  if (!id && !slug && !name) return null;
  return { id: id ? String(id) : '', slug, name, raw: rawGroup };
}

/**
 * Is the viewer an active member of the post's group?
 * true / false only when a payload field or prop actually says so;
 * undefined when unknown (plain feed payloads) so member UI is never
 * replaced by a Join button on a guess.
 */
export function viewerIsGroupMember(post, { isGroupMember, groupViewerRole } = {}) {
  if (typeof isGroupMember === 'boolean') return isGroupMember;
  if (!post) return undefined;
  const group = post.group || post.communityGroup || {};
  const status =
    post.viewerGroupStatus ??
    post.myGroupStatus ??
    post.viewerMembershipStatus ??
    group.myStatus ??
    group.viewerStatus ??
    post.membership?.status ??
    post.viewerMembership?.status;
  if (status != null && status !== '') return status === 'active';
  for (const value of [
    post.isGroupMember,
    post.viewerIsMember,
    post.viewerIsGroupMember,
    post.isMember,
    group.isMember,
    group.viewerIsMember,
  ]) {
    if (typeof value === 'boolean') return value;
  }
  // Interaction flags the backend may send for non-members.
  if (post.canInteract === false || post.canReact === false || post.canComment === false) {
    return false;
  }
  // A role field that is present-but-null means "not a member";
  // absent/undefined means the payload simply did not say.
  if (groupViewerRole !== undefined) return Boolean(normalizeGroupRole(groupViewerRole));
  for (const value of [post.viewerGroupRole, post.groupViewerRole, post.myGroupRole]) {
    if (value !== undefined) return Boolean(normalizeGroupRole(value));
  }
  return undefined;
}

/** Public-group post shown to a known non-member (feed / group page). */
export function isNonMemberGroupPost(post, options = {}) {
  const info = groupInfoOfPost(post);
  if (!info || !(info.slug || info.id)) return false;
  return viewerIsGroupMember(post, options) === false;
}
