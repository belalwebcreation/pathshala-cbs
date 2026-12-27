import { REACTIONS } from '@/constants';

export function getReactionTotal(reactions = {}) {
  return Object.values(reactions).reduce((sum, count) => sum + (Number(count) || 0), 0);
}

export function getTopReactions(reactions = {}, limit = 3) {
  return REACTIONS.map((meta) => ({
    ...meta,
    count: Number(reactions[meta.key]) || 0,
  }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export const POST_TYPE_LABELS = {
  general: { bn: 'সাধারণ পোস্ট', en: 'Post', tone: 'neutral' },
  discussion: { bn: 'আলোচনা', en: 'Discussion', tone: 'secondary' },
  review: { bn: 'বই পর্যালোচনা', en: 'Book Review', tone: 'accent' },
  question: { bn: 'প্রশ্ন', en: 'Question', tone: 'primary' },
  quote: { bn: 'উদ্ধৃতি', en: 'Quote', tone: 'success' },
  announcement: { bn: 'ঘোষণা', en: 'Announcement', tone: 'warning' },
};
