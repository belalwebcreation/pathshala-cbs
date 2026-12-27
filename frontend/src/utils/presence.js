const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const bn = (n) => String(n).replace(/\d/g, (d) => BN_DIGITS[d]);

/** Facebook-style presence label: Active now / Active Xm ago / Active Xh ago / Active Xd ago. */
export function presenceLabel(participant, isBangla) {
  if (!participant) return '';
  if (participant.online) return isBangla ? 'এখন সক্রিয়' : 'Active now';
  const t = participant.lastSeen ? new Date(participant.lastSeen).getTime() : NaN;
  if (!Number.isFinite(t)) return isBangla ? 'অফলাইন' : 'Offline';
  const mins = Math.max(1, Math.floor((Date.now() - t) / 60000));
  if (mins < 60) return isBangla ? `${bn(mins)} মিনিট আগে সক্রিয় ছিলেন` : `Active ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return isBangla ? `${bn(hours)} ঘণ্টা আগে সক্রিয় ছিলেন` : `Active ${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return isBangla ? `${bn(days)} দিন আগে সক্রিয় ছিলেন` : `Active ${days}d ago`;
  return isBangla ? 'অনেক আগে সক্রিয় ছিলেন' : 'Active a while ago';
}
