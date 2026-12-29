import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flag,
  Heart,
  Pencil,
  Reply,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import {
  authorGroupRoleOf,
  canDeleteGroupContent,
  groupInfoOfPost,
  viewerGroupRoleOf,
  viewerIsGroupMember,
} from '@/components/groups/communityGroupUi';
import { cn, formatRelativeDate } from '@/utils/cn';

function renderMentionText(text) {
  return text.split(/(@[a-zA-Z0-9._-]+)/g).map((part, idx) =>
    part.startsWith('@') ? (
      <span key={idx} className="font-semibold text-secondary">
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function CommentItem({
  postId,
  item,
  parentId = null,
  onReplyClick,
  // Community-group context (from PostCard / group detail page):
  // owner/admin/moderator may delete others' comments (hierarchy
  // respected); readOnly = known non-member of a public group.
  groupViewerRole,
  groupOwnerId,
  groupMemberRoles,
  readOnly = false,
}) {
  const { isBangla, lang } = useTranslation();
  const currentUser = useFeedStore((s) => s.currentUser);
  const toggleCommentLike = useFeedStore((s) => s.toggleCommentLike);
  const editComment = useFeedStore((s) => s.editComment);
  const deleteComment = useFeedStore((s) => s.deleteComment);
  const reportContent = useFeedStore((s) => s.reportContent);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.content);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Author check is independent of group membership: own comment
  // stays deletable/editable even after leaving or being banned.
  const isOwner =
    Boolean(currentUser?.id) && String(currentUser.id) === String(item.author.id);
  const viewerRole = viewerGroupRoleOf(item, groupViewerRole);
  const canDelete = canDeleteGroupContent({
    isAuthor: isOwner,
    viewerRole,
    authorRole: authorGroupRoleOf(item, { groupOwnerId, memberRoles: groupMemberRoles }),
    canDeleteFlag: item.canDelete,
  });

  const handleSave = async () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    try {
      await editComment(postId, item.id, trimmed, parentId);
      setEditing(false);
      toast.success(isBangla ? 'মন্তব্য আপডেট হয়েছে।' : 'Comment updated.');
    } catch (error) {
      toast.error(error?.message || 'Update failed.');
    }
  };

  return (
    <div className={cn('flex gap-2.5', parentId && 'pl-8 sm:pl-10')}>
      <Avatar name={item.author.fullName} src={item.author.avatarUrl} size="sm" className="mt-0.5" />
      <div className="flex-1 min-w-0 space-y-1">
        <div className="rounded-2xl bg-bg px-3.5 py-2.5 border border-line/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-ink truncate">
              {item.author.fullName}
            </span>
            <span className="text-[11px] text-ink-muted shrink-0">
              {formatRelativeDate(item.createdAt, lang)}
            </span>
          </div>

          {editing ? (
            <div className="mt-2 space-y-2">
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="w-full rounded-xl border border-line bg-surface p-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
              <div className="flex items-center gap-2 justify-end">
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  {isBangla ? 'বাতিল' : 'Cancel'}
                </Button>
                <Button size="sm" variant="primary" onClick={handleSave}>
                  {isBangla ? 'সংরক্ষণ' : 'Save'}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink mt-1 leading-relaxed break-words">
              {renderMentionText(item.content)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 px-2 text-xs text-ink-muted">
          {!readOnly && (
          <button
            type="button"
            onClick={() => toggleCommentLike(postId, item.id, parentId).catch((e) => toast.error(e?.message || 'Failed.'))}
            className={cn(
              'inline-flex items-center gap-1 font-medium hover:text-danger transition-colors cursor-pointer',
              item.likedByMe && 'text-danger'
            )}
          >
            <Heart className={cn('h-3.5 w-3.5', item.likedByMe && 'fill-current')} />
            <span>{item.likeCount || 0}</span>
          </button>
          )}

          {!parentId && !readOnly && (
            <button
              type="button"
              onClick={() => onReplyClick(item)}
              className="inline-flex items-center gap-1 font-medium hover:text-secondary transition-colors cursor-pointer"
            >
              <Reply className="h-3.5 w-3.5" />
              <span>{isBangla ? 'রিপ্লাই' : 'Reply'}</span>
            </button>
          )}

          {isOwner && !editing && (
            <button
              type="button"
              onClick={() => {
                setDraft(item.content);
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 font-medium hover:text-ink cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              <span>{isBangla ? 'সম্পাদনা' : 'Edit'}</span>
            </button>
          )}
          {canDelete && !editing && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 font-medium hover:text-danger cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>{isBangla ? 'মুছুন' : 'Delete'}</span>
            </button>
          )}

          {!isOwner && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await reportContent({ targetType: 'comment', targetId: item.id, reason: 'other' });
                  toast.success(
                    isBangla
                      ? 'রিপোর্টটি মডারেশন টিমের কাছে পাঠানো হয়েছে।'
                      : 'Report sent to the moderation team.'
                  );
                } catch (error) {
                  toast.error(
                    error?.status === 409
                      ? isBangla
                        ? 'আপনি ইতিমধ্যে এই মন্তব্যটি রিপোর্ট করেছেন।'
                        : 'You already have an open report for this comment.'
                      : error?.message || 'Report failed.'
                  );
                }
              }}
              className="inline-flex items-center gap-1 font-medium hover:text-warning cursor-pointer"
            >
              <Flag className="h-3 w-3" />
              <span>{isBangla ? 'রিপোর্ট' : 'Report'}</span>
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={isBangla ? 'মন্তব্যটি মুছে ফেলবেন?' : 'Delete this comment?'}
        description={
          isOwner
            ? isBangla
              ? 'মুছে ফেললে মন্তব্যটি আর ফিরে পাওয়া যাবে না।'
              : 'This comment will be permanently deleted.'
            : isBangla
              ? 'মডারেশন হিসেবে এই মন্তব্যটি মুছে ফেলা হবে এবং আর ফিরে পাওয়া যাবে না।'
              : 'As a group moderator, this comment will be permanently deleted.'
        }
        confirmLabel={isBangla ? 'মুছে ফেলুন' : 'Delete'}
        isLoading={isDeleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setIsDeleting(true);
          try {
            await deleteComment(postId, item.id, parentId);
            setConfirmDelete(false);
            toast.success(isBangla ? 'মন্তব্য মুছে ফেলা হয়েছে।' : 'Comment deleted.');
          } catch (error) {
            toast.error(error?.message || 'Delete failed.');
          } finally {
            setIsDeleting(false);
          }
        }}
      />
    </div>
  );
}

export function CommentSection({
  post,
  groupViewerRole,
  groupOwnerId,
  groupMemberRoles,
  isGroupMember,
}) {
  const { isBangla } = useTranslation();
  const currentUser = useFeedStore((s) => s.currentUser);
  const addComment = useFeedStore((s) => s.addComment);
  const addReply = useFeedStore((s) => s.addReply);
  const loadMoreComments = useFeedStore((s) => s.loadMoreComments);
  const commentsMeta = useFeedStore((s) => s.commentsMeta[post.id]);

  // Known non-member of the post's public group: read-only thread
  // (no composer/like/reply that would error) with a Join link.
  const groupInfo = groupInfoOfPost(post);
  const readOnly =
    Boolean(groupInfo && (groupInfo.slug || groupInfo.id)) &&
    viewerIsGroupMember(post, { isGroupMember, groupViewerRole }) === false;
  const joinPath = groupInfo
    ? `/community-groups/${encodeURIComponent(groupInfo.slug || groupInfo.id)}`
    : '';

  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState(null);
  const [replyText, setReplyText] = useState('');

  const handleAddComment = async (e) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) return;
    try {
      await addComment(post.id, trimmed);
      setCommentText('');
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'মন্তব্য পাঠানো যায়নি।' : 'Could not post the comment.'));
    }
  };

  const handleAddReply = async (e) => {
    e.preventDefault();
    if (!replyTarget) return;
    const trimmed = replyText.trim();
    if (!trimmed) return;
    try {
      await addReply(post.id, replyTarget.id, trimmed);
      setReplyText('');
      setReplyTarget(null);
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'রিপ্লাই পাঠানো যায়নি।' : 'Could not post the reply.'));
    }
  };

  return (
    <div className="border-t border-line pt-4 space-y-4">
      {readOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-muted px-3.5 py-2.5">
          <p className="text-xs text-ink-muted">
            {isBangla
              ? 'মন্তব্য করতে গ্রুপে যোগ দিন।'
              : 'Join the group to comment.'}
          </p>
          <Link
            to={joinPath}
            className="inline-flex items-center rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover transition-colors"
          >
            {isBangla ? 'যোগ দিন / Join group' : 'Join group / যোগ দিন'}
          </Link>
        </div>
      ) : (
      <form onSubmit={handleAddComment} className="flex items-start gap-2.5">
        <Avatar name={currentUser?.fullName || 'সদস্য'} src={currentUser?.avatarUrl} size="sm" className="mt-1" />
        <div className="flex-1 flex gap-2">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={
              isBangla
                ? 'মতামত লিখুন... (@username দিয়ে মেনশন করুন)'
                : 'Write a comment... (use @username to mention)'
            }
            aria-label={isBangla ? 'মন্তব্য লিখুন' : 'Write a comment'}
            className="flex-1 h-10 px-3.5 rounded-xl border border-line bg-bg text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/30"
          />
          <Button type="submit" variant="primary" size="icon" aria-label="Send comment" disabled={!commentText.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </form>
      )}

      {(post.comments || []).length === 0 ? (
        <p className="text-xs text-ink-muted text-center py-2">
          {readOnly
            ? isBangla
              ? 'এখনো কোনো মন্তব্য নেই।'
              : 'No comments yet.'
            : isBangla
              ? 'এখনো কোনো মন্তব্য নেই — প্রথম মন্তব্যটি করুন!'
              : 'No comments yet. Start the discussion!'}
        </p>
      ) : (
        <div className="space-y-4">
          {post.comments.map((comment) => (
            <div key={comment.id} className="space-y-2.5">
              <CommentItem
                postId={post.id}
                item={comment}
                groupViewerRole={groupViewerRole}
                groupOwnerId={groupOwnerId}
                groupMemberRoles={groupMemberRoles}
                readOnly={readOnly}
                onReplyClick={(target) => {
                  setReplyTarget(target);
                  setReplyText(`@${target.author.username} `);
                }}
              />

              {(comment.replies || []).map((reply) => (
                <CommentItem
                  key={reply.id}
                  postId={post.id}
                  item={reply}
                  parentId={comment.id}
                  groupViewerRole={groupViewerRole}
                  groupOwnerId={groupOwnerId}
                  groupMemberRoles={groupMemberRoles}
                  readOnly={readOnly}
                />
              ))}

              {replyTarget?.id === comment.id && (
                <form
                  onSubmit={handleAddReply}
                  className="pl-8 sm:pl-10 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={isBangla ? 'রিপ্লাই লিখুন...' : 'Write a reply...'}
                    className="flex-1 h-9 px-3 rounded-xl border border-line bg-bg text-sm text-ink focus:outline-none focus:ring-2 focus:ring-secondary/30"
                    autoFocus
                  />
                  <Button type="submit" size="sm" variant="secondary" disabled={!replyText.trim()}>
                    {isBangla ? 'পাঠান' : 'Reply'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setReplyTarget(null)}
                  >
                    {isBangla ? 'বাতিল' : 'Cancel'}
                  </Button>
                </form>
              )}
            </div>
          ))}

          {commentsMeta?.hasMore && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={commentsMeta.isLoadingMore}
                onClick={() =>
                  loadMoreComments(post.id).catch((error) =>
                    toast.error(error?.message || (isBangla ? 'আরও মন্তব্য লোড করা যায়নি।' : 'Could not load more comments.'))
                  )
                }
              >
                {isBangla ? 'আরও মন্তব্য দেখুন' : 'Load more comments'}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
