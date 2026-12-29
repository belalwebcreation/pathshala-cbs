import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Handshake, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/common/Button';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

/**
 * Follow button with the four mutual-follow states:
 *   Follow · Following · Follow Back · Friends 🤝 (mutual, click = unfollow)
 * A follow that completes a mutual pair celebrates and offers the chat
 * the backend just opened.
 */
export function FollowButton({ member, disabled = false, size = 'sm' }) {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const followingUsernames = useMemberStore((s) => s.followingUsernames);
  const toggleFollow = useMemberStore((s) => s.toggleFollow);
  const [busy, setBusy] = useState(false);

  const isFollowing = followingUsernames.includes(member.username);
  const followsMe = Boolean(member.followsMe);
  const isMutual = isFollowing && followsMe;

  const state = isMutual
    ? {
        variant: 'secondary',
        Icon: Handshake,
        label: isBangla ? 'বন্ধু 🤝' : 'Friends 🤝',
        title: isBangla
          ? 'আপনারা একে অপরকে follow করেন — Messenger-এ চ্যাট করা যাবে। আনফলো করতে ক্লিক করুন।'
          : 'You follow each other — Messenger chat is open. Click to unfollow.',
      }
    : isFollowing
      ? {
          variant: 'outline',
          Icon: UserMinus,
          label: isBangla ? 'অনুসরণ করছেন' : 'Following',
          title: isBangla
            ? 'Follow back পেলেই Messenger-এ চ্যাট করতে পারবেন। আনফলো করতে ক্লিক করুন।'
            : 'You can message after follow back. Click to unfollow.',
        }
      : followsMe
        ? {
            variant: 'primary',
            Icon: UserCheck,
            label: isBangla ? 'ফলো ব্যাক করুন' : 'Follow Back',
            title: isBangla
              ? 'তিনি আপনাকে follow করেন — follow back করলেই Messenger-এ চ্যাট খুলে যাবে।'
              : 'They follow you — follow back to open Messenger chat.',
          }
        : {
            variant: 'primary',
            Icon: UserPlus,
            label: isBangla ? 'ফলো করুন' : 'Follow',
            title: isBangla
              ? 'Follow করুন; তিনি follow back করলে Messenger-এ চ্যাট করতে পারবেন।'
              : 'Follow them; Messenger chat unlocks when they follow back.',
          };

  const handleClick = async () => {
    setBusy(true);
    try {
      const result = await toggleFollow(member.username, member);
      if (!result) return;
      if (result.following && result.mutual) {
        toast.success(
          isBangla
            ? `🎉 ${member.fullName} এখন আপনার বন্ধু! Messenger-এ চ্যাট খুলে গেছে।`
            : `🎉 You and ${member.fullName} are now friends! Messenger chat is open.`,
          result.conversationId
            ? {
                action: {
                  label: isBangla ? 'চ্যাট করুন' : 'Chat',
                  onClick: () =>
                    navigate(
                      `${ROUTES.MESSAGES}?conversation=${result.conversationId}`
                    ),
                },
              }
            : undefined
        );
      } else if (result.following) {
        toast.success(
          isBangla
            ? `${member.fullName}-কে ফলো করা হয়েছে। তিনি follow back করলেই Messenger-এ চ্যাট করতে পারবেন।`
            : `Now following ${member.fullName}. Messenger chat unlocks when they follow back.`
        );
      } else {
        toast.success(
          isBangla
            ? `${member.fullName}-কে আনফলো করা হয়েছে।`
            : `Unfollowed ${member.fullName}.`
        );
      }
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    } finally {
      setBusy(false);
    }
  };

  const { Icon } = state;
  return (
    <Button
      variant={state.variant}
      size={size}
      disabled={disabled || busy}
      title={state.title}
      onClick={handleClick}
    >
      <Icon className="h-3.5 w-3.5" />
      <span>{state.label}</span>
    </Button>
  );
}
