export const BRAND = {
  nameBn: 'পাঠশালা CBS',
  nameEn: 'Pathshala CBS',
  taglineBn: 'পাঠক, চিন্তাবিদ ও সাহিত্যপ্রেমীদের এক অভিন্ন ডিজিটাল আড্ডা।',
  taglineEn: 'A Community of Readers, Thinkers & Literature Lovers.',
  colors: {
    primary: '#243B64',
    secondary: '#3563A9',
    accent: '#E8A83E',
    background: '#F5F7FB',
    surface: '#FFFFFF',
    textMain: '#172033',
    textSecondary: '#64748B',
    border: '#E2E8F0',
    success: '#16A34A',
    warning: '#F59E0B',
    danger: '#DC2626',
  },
};

export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  MODERATOR: 'moderator',
  CONTENT_MODERATOR: 'content_moderator',
  COMMUNITY_MANAGER: 'community_manager',
  MEMBER: 'member',
};

export const ADMIN_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.MODERATOR,
  ROLES.CONTENT_MODERATOR,
  ROLES.COMMUNITY_MANAGER,
];

export const DISCUSSION_CATEGORIES = [
  { slug: 'bangla-sahitya', nameBn: 'বাংলা সাহিত্য', nameEn: 'Bangla Literature' },
  { slug: 'english-literature', nameBn: 'ইংরেজি সাহিত্য', nameEn: 'English Literature' },
  { slug: 'world-literature', nameBn: 'বিশ্বসাহিত্য', nameEn: 'World Literature' },
  { slug: 'poetry', nameBn: 'কবিতা', nameEn: 'Poetry' },
  { slug: 'novel', nameBn: 'উপন্যাস', nameEn: 'Novel' },
  { slug: 'short-story', nameBn: 'ছোটগল্প', nameEn: 'Short Story' },
  { slug: 'philosophy', nameBn: 'দর্শন', nameEn: 'Philosophy' },
  { slug: 'history', nameBn: 'ইতিহাস', nameEn: 'History' },
  { slug: 'science-knowledge', nameBn: 'বিজ্ঞান ও জ্ঞান', nameEn: 'Science & Knowledge' },
  { slug: 'book-reviews', nameBn: 'বই পর্যালোচনা', nameEn: 'Book Reviews' },
  { slug: 'open-discussion', nameBn: 'মুক্ত আলোচনা', nameEn: 'Open Discussion' },
];

export const REACTIONS = [
  { key: 'like', labelBn: 'পছন্দ', labelEn: 'Like', emoji: '👍' },
  { key: 'love', labelBn: 'ভালোবাসা', labelEn: 'Love', emoji: '❤️' },
  { key: 'care', labelBn: 'যত্ন', labelEn: 'Care', emoji: '🤗' },
  { key: 'haha', labelBn: 'হাসি', labelEn: 'Haha', emoji: '😄' },
  { key: 'wow', labelBn: 'বাহ্', labelEn: 'Wow', emoji: '😮' },
  { key: 'sad', labelBn: 'কষ্ট', labelEn: 'Sad', emoji: '😢' },
  { key: 'insightful', labelBn: 'চিন্তাশীল', labelEn: 'Insightful', emoji: '💡' },
];
