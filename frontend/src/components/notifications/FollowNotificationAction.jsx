import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MessageSquare, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/common/Button';
import { useMemberStore } from '@/store/useMemberStore';
import { ROUTES } from '@/constants/routes';

export function FollowNotificationAction({ item, isBangla, onOpen, onDone }) {
  const toggleFollowById = useMemberStore((s) => s.toggleFollowById);
  const navigate = useNavigate();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!item) return null;
  const state = item.followState;
  if (item.type === 'follow_back' && item.link) {
    return <div className="mt-2 pl-[54px]"><Link to={item.link} onClick={() => { onOpen?.(); onDone?.(); }} className="inline-flex"><Button size="sm"><MessageSquare className="h-3.5 w-3.5" />{isBangla ? 'চ্যাট করুন' : 'Chat'}</Button></Link></div>;
  }
  if (item.type !== 'follow' || !item.actorId) return null;
  if (done || state?.isFollowing) {
    return state?.isMutual || done ? <div className="mt-2 pl-[54px] text-xs font-semibold text-success">{isBangla ? '✓ বন্ধু — Messenger-এ চ্যাট করা যাবে' : '✓ Friends — Messenger chat open'}</div> : null;
  }
  return (
    <div className="mt-2 pl-[54px]">
      <Button size="sm" disabled={busy} onClick={async (e) => {
        e.preventDefault(); e.stopPropagation(); setBusy(true);
        try {
          const result = await toggleFollowById(item.actorId, item.actorUsername);
          if (result?.following) setDone(true);
          onOpen?.();
          if (result?.mutual) toast.success(isBangla ? `🎉 ${item.actorName} এখন আপনার বন্ধু!` : `🎉 You and ${item.actorName} are now friends!`, result.conversationId ? { action: { label: isBangla ? 'চ্যাট করুন' : 'Chat', onClick: () => navigate(`${ROUTES.MESSAGES}?conversation=${result.conversationId}`) } } : undefined);
        } catch (err) { toast.error(err?.message || 'Failed'); } finally { setBusy(false); }
      }}><UserCheck className="h-3.5 w-3.5" />{isBangla ? 'ফলো ব্যাক করুন' : 'Follow Back'}</Button>
    </div>
  );
}
