/**
 * Who may use the Messenger composer in a group conversation.
 * When onlyAdminsCanSend is on, non-admin members get a disabled
 * composer with a notice instead of a send that errors server-side.
 * The viewer's role is read defensively: explicit flags first
 * (canSend / isGroupAdmin), then myRole/viewerRole/membership role,
 * then the members list. When the role is genuinely unknown (members
 * not loaded yet) the composer stays enabled — locking out an admin
 * on a guess is worse; the backend still enforces the rule, and the
 * page/dock lazily load the conversation detail to resolve it.
 */
export function conversationViewerRole(conversation, currentUserId) {
  if (!conversation) return null;
  const role =
    conversation.myRole ||
    conversation.viewerRole ||
    conversation.membership?.role ||
    (conversation.members || []).find(
      (m) => currentUserId && String(m.id) === String(currentUserId)
    )?.role;
  return role ? String(role).toLowerCase() : null;
}

export function isComposerBlocked(conversation, currentUserId) {
  if (!conversation?.onlyAdminsCanSend) return false;
  if (conversation.type && conversation.type !== 'group') return false;
  if (conversation.canSend === true) return false;
  if (conversation.isGroupAdmin === true) return false;
  const role = conversationViewerRole(conversation, currentUserId);
  if (role === 'admin' || role === 'owner') return false;
  if (conversation.canSend === false || conversation.isGroupAdmin === false) return true;
  if (role) return true; // known non-admin member
  // Members loaded but the viewer is not among them: not an admin.
  if (currentUserId && conversation.members?.length) return true;
  return false; // role unknown yet — do not lock out on a guess
}

/** Role unknown while an only-admins restriction is on: detail load can resolve it. */
export function composerRoleUnknown(conversation, currentUserId) {
  if (!conversation?.onlyAdminsCanSend) return false;
  if (conversation.type && conversation.type !== 'group') return false;
  if (typeof conversation.canSend === 'boolean') return false;
  if (typeof conversation.isGroupAdmin === 'boolean') return false;
  if (conversationViewerRole(conversation, currentUserId)) return false;
  return !(conversation.members?.length);
}

