/**
 * DEVELOPMENT-ONLY SAMPLE DATA (Phase 3 UI preview).
 * Strictly separated so it can be cleanly removed once `/api/v1/posts`
 * and `/api/v1/comments` are wired in Phase 12.
 * Never ship hardcoded sample posts as production database records.
 */

export const DEV_CURRENT_USER = {
  id: 'dev-user-self',
  fullName: 'রাফি আহমেদ',
  username: 'rafi_reads',
  avatarUrl: '',
  isModerator: true,
};

export const DEV_INITIAL_POSTS = [
  {
    id: 'post-1',
    author: {
      id: 'user-anu',
      fullName: 'আনিকা তাবাসসুম',
      username: 'anika_sahitya',
      avatarUrl: '',
      roleLabel: 'সাহিত্য সম্পাদক',
    },
    postType: 'announcement',
    category: 'bangla-sahitya',
    visibility: 'public',
    isPinned: true,
    isFollowingAuthor: true,
    content:
      'পাঠশালা CBS-এর নতুন ডিজিটাল ঠিকানায় সবাইকে স্বাগতম! এই মাসের পাঠ-চ্যালেঞ্জের বিষয়: “বাংলা কথাসাহিত্যের অবিস্মরণীয় চরিত্র”। আপনারা কোন চরিত্রটি নিয়ে আলোচনা করতে চান? মন্তব্যে জানান এবং চাইলে নিজের পছন্দের বইয়ের রিভিউ শেয়ার করুন।',
    media: [],
    createdAt: '2026-12-26T09:30:00.000Z',
    updatedAt: '2026-12-26T09:30:00.000Z',
    reactions: {
      like: 14,
      love: 22,
      care: 5,
      haha: 0,
      wow: 3,
      sad: 0,
      insightful: 18,
    },
    reactors: [
      { id: 'u1', fullName: 'তানভীর হাসান', reaction: 'love' },
      { id: 'u2', fullName: 'সাদিয়া আফরিন', reaction: 'insightful' },
      { id: 'u3', fullName: 'মেহেদী করিম', reaction: 'like' },
    ],
    shareCount: 9,
    comments: [
      {
        id: 'c-1',
        author: {
          id: 'u1',
          fullName: 'তানভীর হাসান',
          username: 'tanvir_books',
        },
        content: 'আমি শরৎচন্দ্রের “শ্রীকান্ত” ও মানিক বন্দ্যোপাধ্যায়ের “কুবের” চরিত্র নিয়ে লিখতে চাই! @anika_sahitya চমৎকার উদ্যোগ।',
        createdAt: '2026-12-26T10:12:00.000Z',
        likeCount: 6,
        likedByMe: false,
        replies: [
          {
            id: 'c-1-r1',
            author: {
              id: 'user-anu',
              fullName: 'আনিকা তাবাসসুম',
              username: 'anika_sahitya',
            },
            content: 'অসাধারণ পছন্দ @tanvir_books! আপনার লেখাটার অপেক্ষায় রইলাম।',
            createdAt: '2026-12-26T10:30:00.000Z',
            likeCount: 3,
            likedByMe: true,
          },
        ],
      },
    ],
  },
  {
    id: 'post-2',
    author: {
      id: 'user-farhan',
      fullName: 'ফারহান চৌধুরী',
      username: 'farhan_notes',
      avatarUrl: '',
    },
    postType: 'review',
    category: 'book-reviews',
    visibility: 'public',
    isPinned: false,
    isFollowingAuthor: true,
    bookMeta: {
      title: 'পদ্মা নদীর মাঝি',
      bookAuthor: 'মানিক বন্দ্যোপাধ্যায়',
      rating: 5,
    },
    content:
      'পঞ্চমবারের মতো পড়লাম “পদ্মা নদীর মাঝি”, তবু প্রতিবার যেন নতুন কোনো স্তর উন্মোচিত হয়। কুবের, কপিলা আর হোসেন মিয়ার জটিল মনস্তত্ত্ব বাংলা উপন্যাসে আজও অতুলনীয়। বিশেষ করে পদ্মার তীরের শ্রমজীবী মানুষের আশা-নিরাশার ভাষায় যে বাস্তবতা মানিক এঁকেছেন, তা সত্যিই নাড়িয়ে দেয়।\n\nযারা এখনো পড়েননি, এই শীতে অবশ্যই একবার পড়ে দেখতে পারেন।',
    media: [
      {
        id: 'm-1',
        url: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=900&q=80',
        alt: 'বই ও পড়ার টেবিল',
      },
    ],
    createdAt: '2026-12-25T16:45:00.000Z',
    updatedAt: '2026-12-25T16:45:00.000Z',
    reactions: {
      like: 9,
      love: 17,
      care: 2,
      haha: 0,
      wow: 6,
      sad: 1,
      insightful: 14,
    },
    reactors: [
      { id: 'u2', fullName: 'সাদিয়া আফরিন', reaction: 'love' },
      { id: 'u4', fullName: 'নাহিদ ইসলাম', reaction: 'insightful' },
    ],
    shareCount: 4,
    comments: [
      {
        id: 'c-2',
        author: {
          id: 'u4',
          fullName: 'নাহিদ ইসলাম',
          username: 'nahid_lit',
        },
        content: 'হোসেন মিয়া চরিত্রটি নিয়ে আমার সবসময়ই কৌতূহল কাজ করে — সে কি ত্রাণকর্তা নাকি পুঁজিপতির রূপক?',
        createdAt: '2026-12-25T18:05:00.000Z',
        likeCount: 8,
        likedByMe: false,
        replies: [],
      },
    ],
  },
  {
    id: 'post-3',
    author: {
      id: 'user-sadia',
      fullName: 'সাদিয়া আফরিন',
      username: 'sadia_poetry',
      avatarUrl: '',
    },
    postType: 'question',
    category: 'world-literature',
    visibility: 'public',
    isPinned: false,
    isFollowingAuthor: false,
    content:
      'রুশ সাহিত্যে প্রবেশ করার জন্য নতুন পাঠকের কোন বই দিয়ে শুরু করা ভালো হবে? “ক্রাইম অ্যান্ড পানিশমেন্ট” নাকি টলস্টয়ের ছোটগল্পগুলো? আপনাদের ব্যক্তিগত অভিজ্ঞতা শেয়ার করুন।',
    media: [],
    createdAt: '2026-12-24T12:15:00.000Z',
    updatedAt: '2026-12-24T12:15:00.000Z',
    reactions: {
      like: 11,
      love: 3,
      care: 1,
      haha: 0,
      wow: 0,
      sad: 0,
      insightful: 12,
    },
    reactors: [{ id: 'u1', fullName: 'তানভীর হাসান', reaction: 'insightful' }],
    shareCount: 2,
    comments: [],
  },
  {
    id: 'post-4',
    author: {
      id: 'dev-user-self',
      fullName: 'রাফি আহমেদ',
      username: 'rafi_reads',
      avatarUrl: '',
    },
    postType: 'quote',
    category: 'poetry',
    visibility: 'public',
    isPinned: false,
    isFollowingAuthor: false,
    content:
      '“মানুষ তার স্বপ্নের সমান বড় — কিন্তু ভালো বই সেই স্বপ্নকে আরও দূর পর্যন্ত দেখতে শেখায়।”\n\nআজকে রাতে কোন কবিতা বা বইয়ের লাইনটি আপনার মাথায় ঘুরছে?',
    media: [
      {
        id: 'm-2',
        url: 'https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&w=900&q=80',
        alt: 'বইয়ের তাক',
      },
      {
        id: 'm-3',
        url: 'https://images.unsplash.com/photo-1457369804613-52c61a468e7d?auto=format&fit=crop&w=900&q=80',
        alt: 'খোলা বইয়ের পাতা',
      },
    ],
    createdAt: '2026-12-23T20:10:00.000Z',
    updatedAt: '2026-12-23T20:10:00.000Z',
    reactions: {
      like: 8,
      love: 11,
      care: 3,
      haha: 0,
      wow: 1,
      sad: 0,
      insightful: 6,
    },
    reactors: [{ id: 'u3', fullName: 'মেহেদী করিম', reaction: 'love' }],
    shareCount: 3,
    comments: [],
  },
  {
    id: 'post-5',
    author: {
      id: 'user-mehedi',
      fullName: 'মেহেদী করিম',
      username: 'mehedi_history',
      avatarUrl: '',
    },
    postType: 'discussion',
    category: 'history',
    visibility: 'public',
    isPinned: false,
    isFollowingAuthor: false,
    content:
      'বাংলার মধ্যযুগের ইতিহাস জানতে গেলে কেবল পাঠ্যবই নয়, বরং তৎকালীন সাহিত্য ও ভ্রমণকাহিনী (যেমন ইবনে বতুতা বা মঙ্গলকাব্য) পড়া কতটা জরুরি? চলুন একটু গঠনমূলক আলোচনা করি।',
    media: [],
    createdAt: '2026-12-22T14:20:00.000Z',
    updatedAt: '2026-12-22T14:20:00.000Z',
    reactions: {
      like: 7,
      love: 4,
      care: 0,
      haha: 0,
      wow: 2,
      sad: 0,
      insightful: 19,
    },
    reactors: [],
    shareCount: 5,
    comments: [],
  },
];
