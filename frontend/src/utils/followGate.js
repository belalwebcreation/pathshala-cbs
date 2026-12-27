/** Mutual-follow direct-messaging gate: shared copy + error detection. */

export function isFollowBackRequired(error) {
  return error?.code === 'FOLLOW_BACK_REQUIRED';
}

export function followBackRequiredText(isBangla) {
  return isBangla
    ? 'Messenger-এ চ্যাট করতে দুজনকেই একে অপরকে follow করতে হবে। Follow back পেলেই message করতে পারবেন।'
    : 'Messenger chat unlocks when you follow each other. You can message after follow back.';
}

export function mutualRuleText(isBangla) {
  return isBangla
    ? 'পাঠশালা CBS Messenger-এ ব্যক্তিগত চ্যাট শুধু তখনই চালু হয়, যখন দুজন সদস্য একে অপরকে follow করেন। কাউকে follow করুন — তিনি follow back করলেই আপনাদের চ্যাট স্বয়ংক্রিয়ভাবে খুলে যাবে। গ্রুপ চ্যাটে এই নিয়ম প্রযোজ্য নয়।'
    : 'Private chat on Pathshala CBS Messenger unlocks only when two members follow each other. Follow a member — as soon as they follow you back, your chat opens automatically. Group chats are not affected.';
}
