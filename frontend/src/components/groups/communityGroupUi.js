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
