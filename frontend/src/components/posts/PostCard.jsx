import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bookmark,
  BookOpen,
  Copy,
  Flag,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  Share2,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { ReactionPicker } from '@/components/reactions/ReactionPicker';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { cloudinarySrcSet, cloudinaryUrl } from '@/utils/media';
import { CommentSection } from '@/components/comments/CommentSection';
import { POST_CONTENT_MAX, useFeedStore } from '@/store/useFeedStore';
import { usePostRealtime } from '@/hooks/usePostRealtime';
import { useTranslation } from '@/hooks/useTranslation';
import { DISCUSSION_CATEGORIES, REACTIONS } from '@/constants';
import {
  POST_TYPE_LABELS,
  getReactionTotal,
  getTopReactions,
} from '@/utils/reactions';
import { cn, formatRelativeDate } from '@/utils/cn';
import {
  authorGroupRoleOf,
  canDeleteGroupContent,
  groupInfoOfPost,
  viewerGroupRoleOf,
  viewerIsGroupMember,
} from '@/components/groups/communityGroupUi';

export function PostCard({
  post,
  defaultCommentsOpen = false,
  realtime = false,
  // Community-group overrides: group mods pin via the group endpoint
  // (not the site pin) and report via the group report endpoint.
  canPin,
  onTogglePin,
  onReport,
  // Community-group context: the group detail page passes the
  // viewer's group role / owner id / member-role map; in the feed
  // these are read defensively from the post payload instead.
  groupViewerRole,
  groupOwnerId,
  groupMemberRoles,
  isGroupMember,
}) {
  const { isBangla, lang } = useTranslation();
  const location = useLocation();
  const currentUser = useFeedStore((s) => s.currentUser);
  const userReaction = useFeedStore((s) => s.userReactions[post.id] || null);
  const isBookmarked = useFeedStore((s) => s.bookmarkedIds.includes(post.id));
  const setReaction = useFeedStore((s) => s.setReaction);
  const toggleBookmark = useFeedStore((s) => s.toggleBookmark);
  const togglePinPost = useFeedStore((s) => s.togglePinPost);
  const updatePost = useFeedStore((s) => s.updatePost);
  const deletePost = useFeedStore((s) => s.deletePost);
  const reportContent = useFeedStore((s) => s.reportContent);
  const loadComments = useFeedStore((s) => s.loadComments);
  const sharePost = useFeedStore((s) => s.sharePost);
  const loadReactors = useFeedStore((s) => s.loadReactors);
  const reactorsState = useFeedStore((s) => s.reactorsByPost[post.id]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(defaultCommentsOpen);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(post.content);
  const [showReactors, setShowReactors] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState('');
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [isDeletingPost, setIsDeletingPost] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Live post room: always on PostDetail (realtime prop), otherwise
  // while this card's comments are open.
  usePostRealtime(post.id, realtime || commentsOpen);
  const menuRef = useRef(null);

  // Dropdown: close on outside click / Escape (mouse-leave alone left it
  // stuck open on touch devices).
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // Lightbox: Escape closes.
  useEffect(() => {
    if (!lightboxUrl) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setLightboxUrl('');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxUrl]);

  // Author check is independent of group membership: own post stays
  // editable/deletable even after leaving or being banned from the
  // group it was posted in.
  const isOwner =
    Boolean(currentUser?.id) && String(currentUser.id) === String(post.author.id);
  const isPinned = Boolean(post.isPinned || post.pinnedInGroup);
  // Group moderation: owner/admin/moderator may delete others' group
  // posts (hierarchy respected — never the owner's content unless
  // the viewer is the owner). See canDeleteGroupContent.
  const groupInfo = groupInfoOfPost(post);
  const viewerRole = viewerGroupRoleOf(post, groupViewerRole);
  const canDelete = canDeleteGroupContent({
    isAuthor: isOwner,
    viewerRole,
    authorRole: authorGroupRoleOf(post, {
      groupOwnerId: groupOwnerId || groupInfo?.raw?.ownerId,
      memberRoles: groupMemberRoles,
    }),
    canDeleteFlag: post.canDelete,
  });
  // Public-group post shown to a known non-member: Join CTA instead
  // of reaction/comment actions that would error. Unknown membership
  // (older feed payloads) keeps the normal member UI.
  const memberState = viewerIsGroupMember(post, { isGroupMember, groupViewerRole });
  const showJoinCta =
    !isOwner &&
    Boolean(groupInfo && (groupInfo.slug || groupInfo.id)) &&
    memberState === false;
  const joinPath = groupInfo
    ? `/community-groups/${encodeURIComponent(groupInfo.slug || groupInfo.id)}`
    : '';
  const onGroupPage = Boolean(joinPath) && location.pathname === joinPath;
  const totalReactions = getReactionTotal(post.reactions);
  const topReactions = getTopReactions(post.reactions, 3);
  const typeMeta = POST_TYPE_LABELS[post.postType] || POST_TYPE_LABELS.general;
  const categoryMeta = DISCUSSION_CATEGORIES.find((c) => c.slug === post.category);
  const loadedCommentCount = (post.comments || []).reduce(
    (sum, c) => sum + 1 + (c.replies?.length || 0),
    0
  );
  const commentCount = Math.max(post.commentCount || 0, loadedCommentCount);
  const isLong = post.content.length > 340;
  const displayContent =
    isLong && !expanded ? `${post.content.slice(0, 340)}…` : post.content;

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/posts/${post.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(isBangla ? 'পোস্টের লিংক কপি হয়েছে!' : 'Post link copied!');
      return true;
    } catch {
      toast.info(url);
      return false;
    }
  };

  const handleShare = async () => {
    const url = `${window.location.origin}/posts/${post.id}`;
    // Share/copy first, record the count after: counting first used
    // to delay (or, logged out, 401-toast over) the actual share.
    let shared = false;
    if (navigator.share) {
      try {
        await navigator.share({ url, title: 'Pathshala CBS' });
        shared = true;
      } catch (error) {
        // User dismissed the share sheet: not a share, no copy
        // fallback, no count. Other failures fall through to copy.
        if (error?.name === 'AbortError') return;
      }
    }
    if (!shared) shared = await handleCopyLink();
    if (!shared) return;
    // Logged-out viewers can copy/share the link; the count endpoint
    // needs auth, so skip it instead of surfacing a 401 toast. A
    // failed count for a signed-in user is silent — the share itself
    // already succeeded.
    if (currentUser) sharePost(post.id).catch(() => {});
  };

  const toggleReactors = () => {
    setShowReactors((open) => {
      if (!open && totalReactions > 0) loadReactors(post.id).catch(() => {});
      return !open;
    });
  };

  const handleSaveEdit = async () => {
    const trimmed = editDraft.trim();
    if (!trimmed || trimmed.length > POST_CONTENT_MAX || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      await updatePost(post.id, { content: trimmed });
      setEditing(false);
      toast.success(isBangla ? 'পোস্ট আপডেট হয়েছে।' : 'Post updated.');
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'পোস্ট আপডেট করা যায়নি।' : 'Could not update the post.'));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const toggleComments = () => {
    setCommentsOpen((open) => {
      if (!open) loadComments(post.id).catch(() => {});
      return !open;
    });
  };

  return (
    <>
      <Card className="p-4 sm:p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Avatar name={post.author.fullName} src={post.author.avatarUrl} size="md" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <Link
                  to={`/members/${post.author.username}`}
                  className="text-sm sm:text-base font-semibold text-ink hover:text-secondary transition-colors truncate"
                >
                  {post.author.fullName}
                </Link>
                {isPinned && (
                  <Badge tone="accent">
                    <Pin className="h-3 w-3" />
                    {isBangla ? 'পিন করা' : 'Pinned'}
                  </Badge>
                )}
                {post.status === 'pending' && (
                  <Badge tone="warning">
                    {isBangla ? 'অনুমোদনের অপেক্ষায়' : 'Pending approval'}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted mt-0.5">
                <span>@{post.author.username}</span>
                <span>•</span>
                <span>{formatRelativeDate(post.createdAt, lang)}</span>
                {categoryMeta && (
                  <>
                    <span>•</span>
                    <span className="font-medium text-secondary">
                      {isBangla ? categoryMeta.nameBn : categoryMeta.nameEn}
                    </span>
                  </>
                )}
                {groupInfo && (groupInfo.slug || groupInfo.id) && (
                  <>
                    <span>•</span>
                    <Link
                      to={joinPath}
                      className="inline-flex items-center gap-1 font-medium text-secondary hover:underline"
                    >
                      <Users className="h-3 w-3" aria-hidden="true" />
                      {groupInfo.name || (isBangla ? 'কমিউনিটি গ্রুপ' : 'Community group')}
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Badge tone={typeMeta.tone} className="hidden sm:inline-flex">
              {isBangla ? typeMeta.bn : typeMeta.en}
            </Badge>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Post actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="h-8 w-8 rounded-xl inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 z-30 w-48 rounded-2xl border border-line bg-surface shadow-lg p-1.5 space-y-0.5 text-sm"
                >
                  <button
                    type="button"
                    onClick={() => {
                      handleCopyLink();
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <Copy className="h-4 w-4 text-ink-muted" />
                    <span>{isBangla ? 'লিংক কপি করুন' : 'Copy link'}</span>
                  </button>

                  {(canPin ?? currentUser?.isModerator) && (
                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        try {
                          if (onTogglePin) await onTogglePin(post);
                          else await togglePinPost(post.id);
                        } catch (error) {
                          toast.error(error?.message || 'Pin failed.');
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      <Pin className="h-4 w-4 text-accent" />
                      <span>
                        {isPinned
                          ? isBangla
                            ? 'আনপিন করুন'
                            : 'Unpin post'
                          : isBangla
                            ? 'পিন করুন'
                            : 'Pin post'}
                      </span>
                    </button>
                  )}

                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditDraft(post.content);
                        setEditing(true);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      <Pencil className="h-4 w-4 text-secondary" />
                      <span>{isBangla ? 'সম্পাদনা করুন' : 'Edit post'}</span>
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmDeletePost(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-danger hover:bg-danger/10 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>{isBangla ? 'মুছে ফেলুন' : 'Delete post'}</span>
                    </button>
                  )}

                  {!isOwner && (
                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        if (onReport) {
                          onReport(post);
                          return;
                        }
                        try {
                          await reportContent({ targetType: 'post', targetId: post.id, reason: 'other' });
                          toast.success(
                            isBangla
                              ? 'রিপোর্টটি মডারেশন টিমের কাছে পাঠানো হয়েছে।'
                              : 'Report sent to the moderation team.'
                          );
                        } catch (error) {
                          toast.error(
                            error?.status === 409
                              ? isBangla
                                ? 'আপনি ইতিমধ্যে এই পোস্টটি রিপোর্ট করেছেন।'
                                : 'You already have an open report for this post.'
                              : error?.message || 'Report failed.'
                          );
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-warning hover:bg-warning/10 cursor-pointer"
                    >
                      <Flag className="h-4 w-4" />
                      <span>{isBangla ? 'রিপোর্ট করুন' : 'Report post'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Book Review Metadata */}
        {post.bookMeta && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-sm">
              <BookOpen className="h-4 w-4 text-accent-hover shrink-0" />
              <span className="font-semibold text-ink">{post.bookMeta.title}</span>
              <span className="text-ink-muted">— {post.bookMeta.bookAuthor}</span>
            </div>
            <div className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`Rating ${post.bookMeta.rating} out of 5`}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Star
                  key={i}
                  className={cn(
                    'h-3.5 w-3.5',
                    i < post.bookMeta.rating ? 'fill-current' : 'opacity-30'
                  )}
                />
              ))}
            </div>
          </div>
        )}

        {/* Content */}
        {editing ? (
          <div className="space-y-2.5">
            <textarea
              rows={4}
              value={editDraft}
              maxLength={POST_CONTENT_MAX}
              disabled={isSavingEdit}
              onChange={(e) => setEditDraft(e.target.value)}
              aria-label={isBangla ? 'পোস্ট সম্পাদনা করুন' : 'Edit post'}
              className="w-full rounded-xl border border-line bg-bg p-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-secondary/30 disabled:opacity-60"
            />
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'text-[11px] tabular-nums',
                  editDraft.length >= POST_CONTENT_MAX ? 'text-danger font-semibold' : 'text-ink-muted'
                )}
                aria-live="polite"
              >
                {editDraft.length}/{POST_CONTENT_MAX}
              </span>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" disabled={isSavingEdit} onClick={() => setEditing(false)}>
                  {isBangla ? 'বাতিল' : 'Cancel'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  isLoading={isSavingEdit}
                  disabled={!editDraft.trim() || editDraft.trim().length > POST_CONTENT_MAX}
                  onClick={handleSaveEdit}
                >
                  {isBangla ? 'আপডেট করুন' : 'Save Changes'}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-sm sm:text-[15px] text-ink leading-relaxed whitespace-pre-line break-words">
            {displayContent}
            {isLong && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="ml-1.5 font-semibold text-secondary hover:underline cursor-pointer"
              >
                {expanded
                  ? isBangla
                    ? 'সংক্ষেপে দেখুন'
                    : 'Show less'
                  : isBangla
                    ? 'আরও পড়ুন'
                    : 'Read more'}
              </button>
            )}
          </div>
        )}

        {/* Multi-image grid */}
        {post.media?.length > 0 && (
          <div
            className={cn(
              'grid gap-2 rounded-2xl overflow-hidden',
              post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
            )}
          >
            {post.media.map((item) => {
              const single = post.media.length === 1;
              const aspect =
                single && item.width && item.height
                  ? { aspectRatio: `${item.width} / ${item.height}` }
                  : undefined;
              return (
                <button
                  key={item.id || item.publicId || item.url}
                  type="button"
                  onClick={() => setLightboxUrl(item.url)}
                  className={cn(
                    'block w-full overflow-hidden rounded-xl border border-line bg-surface-muted cursor-zoom-in',
                    single && 'max-h-[420px]'
                  )}
                  style={aspect}
                >
                  <img
                    src={cloudinaryUrl(item.url, 800)}
                    srcSet={cloudinarySrcSet(item.url)}
                    sizes={single ? '(max-width: 720px) 100vw, 680px' : '(max-width: 720px) 50vw, 340px'}
                    alt={item.alt || 'Post media'}
                    loading="lazy"
                    width={item.width || undefined}
                    height={item.height || undefined}
                    className={cn(
                      'w-full object-cover hover:scale-[1.02] transition-transform duration-200',
                      single ? 'max-h-[420px] h-full' : 'h-48 sm:h-56'
                    )}
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Stats row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <button
            type="button"
            onClick={toggleReactors}
            className="inline-flex items-center gap-1.5 hover:text-ink cursor-pointer"
          >
            {topReactions.length > 0 && (
              <span className="inline-flex -space-x-1">
                {topReactions.map((r) => (
                  <span key={r.key} className="text-sm leading-none">
                    {r.emoji}
                  </span>
                ))}
              </span>
            )}
            <span>
              {totalReactions} {isBangla ? 'রিঅ্যাকশন' : 'reactions'}
            </span>
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleComments}
              className="hover:text-ink cursor-pointer"
            >
              {commentCount} {isBangla ? 'মন্তব্য' : 'comments'}
            </button>
            <span>
              {post.shareCount || 0} {isBangla ? 'শেয়ার' : 'shares'}
            </span>
          </div>
        </div>

        {/* Reaction breakdown drawer */}
        {showReactors && totalReactions > 0 && (
          <div className="rounded-xl bg-bg border border-line p-3 space-y-2 text-xs">
            <div className="flex flex-wrap gap-2">
              {REACTIONS.map((r) => {
                const count = post.reactions?.[r.key] || 0;
                if (!count) return null;
                return (
                  <span
                    key={r.key}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface border border-line font-medium text-ink"
                  >
                    {r.emoji} {count}
                  </span>
                );
              })}
            </div>
            {reactorsState?.isLoading ? (
              <p className="text-ink-muted" role="status">
                {isBangla ? 'রিঅ্যাকশন লোড হচ্ছে…' : 'Loading reactions…'}
              </p>
            ) : reactorsState?.error ? (
              <p className="text-ink-muted">
                {isBangla ? 'কে রিঅ্যাক্ট করেছেন তা লোড করা যায়নি।' : 'Could not load who reacted.'}{' '}
                <button
                  type="button"
                  onClick={() => loadReactors(post.id).catch(() => {})}
                  className="font-semibold text-secondary hover:underline cursor-pointer"
                >
                  {isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}
                </button>
              </p>
            ) : reactorsState?.items?.length > 0 ? (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                {reactorsState.items.map((row) => {
                  const meta = REACTIONS.find((r) => r.key === row.type);
                  return (
                    <li key={row.id || row.user.id} className="flex items-center gap-2">
                      <Avatar name={row.user.fullName} src={row.user.avatarUrl} size="sm" />
                      <Link
                        to={`/members/${row.user.username || row.user.id}`}
                        className="font-medium text-ink hover:text-secondary truncate"
                      >
                        {row.user.fullName || row.user.username}
                      </Link>
                      <span aria-label={meta ? (isBangla ? meta.labelBn : meta.labelEn) : row.type}>
                        {meta?.emoji || '👍'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : post.reactors?.length > 0 ? (
              <p className="text-ink-muted">
                {post.reactors.map((u) => u.user?.fullName || u.fullName).filter(Boolean).join(', ')}
                {isBangla ? ' এবং আরও অনেকে রিঅ্যাক্ট করেছেন।' : ' and others reacted.'}
              </p>
            ) : null}
          </div>
        )}

        {/* Action bar (Join CTA for known non-members of the group) */}
        {showJoinCta ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
            <p className="text-xs text-ink-muted">
              {groupInfo.name
                ? isBangla
                  ? `“${groupInfo.name}” গ্রুপের পোস্ট — রিঅ্যাক্ট ও মন্তব্য করতে যোগ দিন।`
                  : `From “${groupInfo.name}” — join the group to react and comment.`
                : isBangla
                  ? 'রিঅ্যাক্ট ও মন্তব্য করতে গ্রুপে যোগ দিন।'
                  : 'Join the group to react and comment.'}
            </p>
            {onGroupPage ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-4 py-2 text-sm font-semibold text-ink-muted">
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {isBangla ? 'যোগ দিন / Join group' : 'Join group / যোগ দিন'}
              </span>
            ) : (
              <Link
                to={joinPath}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {isBangla ? 'যোগ দিন / Join group' : 'Join group / যোগ দিন'}
              </Link>
            )}
          </div>
        ) : (
        <div className="flex items-center justify-between gap-1 pt-2 border-t border-line">
          <ReactionPicker
            activeReaction={userReaction}
            onSelect={(key) =>
              setReaction(post.id, key).catch((error) =>
                toast.error(error?.message || 'Reaction failed.')
              )
            }
          />

          <button
            type="button"
            onClick={toggleComments}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <MessageCircle className="h-4 w-4" />
            <span>{isBangla ? 'মন্তব্য' : 'Comment'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <Share2 className="h-4 w-4" />
            <span className="hidden sm:inline">{isBangla ? 'শেয়ার' : 'Share'}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              try {
                const bookmarked = await toggleBookmark(post.id);
                toast.success(
                  bookmarked
                    ? isBangla
                      ? 'সংরক্ষিত তালিকায় যুক্ত হয়েছে।'
                      : 'Saved to bookmarks.'
                    : isBangla
                      ? 'সংরক্ষিত তালিকা থেকে সরানো হয়েছে।'
                      : 'Removed from bookmarks.'
                );
              } catch (error) {
                toast.error(error?.message || 'Bookmark failed.');
              }
            }}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark post'}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer',
              isBookmarked
                ? 'text-accent-hover bg-accent/15'
                : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
            )}
          >
            <Bookmark className={cn('h-4 w-4', isBookmarked && 'fill-current')} />
            <span className="hidden sm:inline">
              {isBookmarked
                ? isBangla
                  ? 'সংরক্ষিত'
                  : 'Saved'
                : isBangla
                  ? 'সংরক্ষণ'
                  : 'Save'}
            </span>
          </button>
        </div>
        )}

        {/* Threaded comments */}
        {commentsOpen && (
          <CommentSection
            post={post}
            groupViewerRole={groupViewerRole !== undefined ? groupViewerRole : viewerRole ?? undefined}
            groupOwnerId={groupOwnerId || groupInfo?.raw?.ownerId}
            groupMemberRoles={groupMemberRoles}
            isGroupMember={memberState}
          />
        )}
      </Card>

      {/* Lightbox modal */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxUrl('')}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl('')}
            aria-label="Close image preview"
            className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/15 text-white hover:bg-white/25 inline-flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={cloudinaryUrl(lightboxUrl, 1600)}
            alt="Full preview"
            className="max-h-[90vh] max-w-[92vw] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <ConfirmDialog
        open={confirmDeletePost}
        title={isBangla ? 'পোস্টটি মুছে ফেলবেন?' : 'Delete this post?'}
        description={
          isOwner
            ? isBangla
              ? 'মুছে ফেললে পোস্টটি ও এর মন্তব্যগুলো আর ফিরে পাওয়া যাবে না।'
              : 'This post and its comments will be permanently deleted.'
            : isBangla
              ? 'মডারেশন হিসেবে এই পোস্টটি ও এর মন্তব্যগুলো মুছে ফেলা হবে এবং আর ফিরে পাওয়া যাবে না।'
              : 'As a group moderator, this post and its comments will be permanently deleted.'
        }
        confirmLabel={isBangla ? 'মুছে ফেলুন' : 'Delete'}
        isLoading={isDeletingPost}
        onCancel={() => setConfirmDeletePost(false)}
        onConfirm={async () => {
          setIsDeletingPost(true);
          try {
            await deletePost(post.id);
            setConfirmDeletePost(false);
            toast.success(isBangla ? 'পোস্ট মুছে ফেলা হয়েছে।' : 'Post deleted.');
          } catch (error) {
            toast.error(error?.message || 'Delete failed.');
          } finally {
            setIsDeletingPost(false);
          }
        }}
      />
    </>
  );
}
