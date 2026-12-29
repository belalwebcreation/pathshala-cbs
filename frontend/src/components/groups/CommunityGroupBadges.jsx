import { Globe, Lock, ShieldCheck, Crown } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { privacyLabel, roleLabel } from '@/components/groups/communityGroupUi';

export function PrivacyBadge({ privacy, isBangla }) {
  const isPrivate = privacy === 'private';
  return (
    <Badge tone={isPrivate ? 'warning' : 'success'}>
      {isPrivate ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
      {privacyLabel(privacy, isBangla)}
    </Badge>
  );
}

export function RoleBadge({ role, isBangla }) {
  if (role === 'admin' || role === 'owner') {
    return (
      <Badge tone="accent">
        <Crown className="h-3 w-3" />
        {roleLabel(role, isBangla)}
      </Badge>
    );
  }
  if (role === 'moderator') {
    return (
      <Badge tone="secondary">
        <ShieldCheck className="h-3 w-3" />
        {roleLabel(role, isBangla)}
      </Badge>
    );
  }
  return <Badge tone="neutral">{roleLabel(role, isBangla)}</Badge>;
}
