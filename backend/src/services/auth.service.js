import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { MEMBER_STATUS, RESERVED_USERNAMES, ROLES } from '../constants/index.js';
import { exchangeFacebookCode, verifyFacebookAccessToken } from '../integrations/facebook/facebookAuth.client.js';
import { verifyGoogleIdToken } from '../integrations/google/googleAuth.client.js';
import { env } from '../config/env.js';
import { isMailConfigured, passwordResetEmail, sendMail } from '../integrations/mail/mailer.js';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
import { AppAuthCode } from '../models/AppAuthCode.js';
import { BookReview } from '../models/BookReview.js';
import { Bookmark } from '../models/Bookmark.js';
import { ChallengeParticipation } from '../models/ChallengeParticipation.js';
import { Comment } from '../models/Comment.js';
import { CommentReaction } from '../models/CommentReaction.js';
import { CommunityChallenge } from '../models/CommunityChallenge.js';
import { CommunityGroup } from '../models/CommunityGroup.js';
import { CommunityGroupMember } from '../models/CommunityGroupMember.js';
import { ConnectedStorageAccount } from '../models/ConnectedStorageAccount.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Follow } from '../models/Follow.js';
import { Message } from '../models/Message.js';
import { Notification } from '../models/Notification.js';
import { NotificationPreference } from '../models/NotificationPreference.js';
import { Post } from '../models/Post.js';
import { PostMedia } from '../models/PostMedia.js';
import { Reaction } from '../models/Reaction.js';
import { ReadingList } from '../models/ReadingList.js';
import { ReadingListItem } from '../models/ReadingListItem.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { createRefreshTokenPair, signAccessToken } from './token.service.js';
import { disconnectUserSockets } from '../sockets/index.js';
import { adjustReactionsReceived, adjustUserStat } from './userStats.service.js';

const BCRYPT_ROUNDS = 12;
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 60 minutes

// Compared against when the account does not exist / has no password, so
// login response time does not reveal whether an email is registered.
const DUMMY_PASSWORD_HASH =
  '$2b$12$nbxNdCfLzTNZaqD04IDizOw6BM9VU/PD7LjbCZpAYMP0NQsJ5FkG.';

// Two tabs refreshing at the same moment: the loser of the atomic claim
// may still rotate if the token was rotated (not logged out / reused)
// within this window and the family still has a live successor.
export const REFRESH_GRACE_MS = 15_000;
// Micro-race: winner claimed old token but successor create() may not have
// landed yet when loser looks. Retry briefly before declaring reuse.
export const SUCCESSOR_LOOKUP_DELAYS_MS = [20, 40, 80, 160];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function findSuccessorWithRetry(tokenFamily) {
  let successor = await sessionRepository.findActiveByFamily(tokenFamily);
  for (const delay of SUCCESSOR_LOOKUP_DELAYS_MS) {
    if (successor) break;
    await sleep(delay);
    successor = await sessionRepository.findActiveByFamily(tokenFamily);
  }
  return successor;
}

async function generateUniqueUsername(seed) {
  const cleaned = String(seed || 'reader')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 22);
  const base = cleaned.length >= 3 ? cleaned : 'reader';

  if (!RESERVED_USERNAMES.has(base) && !(await userRepository.isUsernameTaken(base))) {
    return base;
  }

  for (let i = 0; i < 6; i += 1) {
    const suffix = crypto.randomInt(100, 9999);
    const candidate = `${base.slice(0, 24)}_${suffix}`;
    if (!(await userRepository.isUsernameTaken(candidate))) {
      return candidate;
    }
  }
  return `reader_${Date.now().toString(36).slice(-6)}`;
}

async function issueSession(user, { userAgent = '', ipAddress = '' }, existingFamily = null) {
  const accessToken = signAccessToken(user);
  const { rawToken, tokenHash, expiresAt } = createRefreshTokenPair();
  const tokenFamily = existingFamily || crypto.randomUUID();

  await sessionRepository.create({
    userId: user._id,
    refreshTokenHash: tokenHash,
    tokenFamily,
    userAgent: String(userAgent).slice(0, 256),
    ipAddress: String(ipAddress).slice(0, 64),
    expiresAt,
  });

  return { accessToken, refreshToken: rawToken };
}

/**
 * The signed-in member's own payload (login/register/refresh/auth-me).
 * Includes their own location, full privacy preferences and join date
 * so profile/settings screens do not need a second fetch; never email,
 * provider ids, password hash or Cloudinary publicIds.
 */
export function toSafeAuthUser(user) {
  const privacy = user.privacy || {};
  return {
    id: String(user._id),
    fullName: user.fullName,
    username: user.username,
    emailVerified: user.emailVerified,
    // Legacy placeholder accounts predate the flag; derive from the
    // placeholder domain when the email happens to be selected.
    hasRealEmail:
      user.hasRealEmail ??
      !(typeof user.email === 'string' && user.email.endsWith('@facebook.pathshala.local')),
    authProvider: user.authProvider,
    avatarUrl: user.avatarUrl || '',
    coverUrl: user.coverUrl || '',
    bio: user.bio || '',
    location: user.location || '',
    privacy: {
      showLocation: privacy.showLocation !== false,
      showReadingLists: privacy.showReadingLists !== false,
      allowMessages: privacy.allowMessages !== false,
      showOnlineStatus: privacy.showOnlineStatus !== false,
      showLastSeen: privacy.showLastSeen !== false,
      readReceipts: privacy.readReceipts !== false,
    },
    role: user.role,
    status: user.status,
    onboardingCompleted: Boolean(user.onboardingCompleted),
    interests: user.interests || [],
    favoriteGenres: user.favoriteGenres || [],
    stats: user.stats || {},
    createdAt: user.createdAt || null,
    usernameChangedAt: user.usernameChangedAt || null,
  };
}

/**
 * Pre-account-takeover guard for OAuth-by-email linking.
 *
 * Local registration has no email verification, so an attacker can
 * pre-register victim@example.com with their own password. When the real
 * owner later signs in with Google/Facebook (provider-verified email),
 * linking must NOT leave the attacker's password (or sessions) alive:
 * clear passwordHash, mark the email verified, revoke every existing
 * session, and make the OAuth provider the account's authProvider.
 * An already-verified account keeps its password — linking is then a
 * legitimate second sign-in method.
 */
export async function linkOAuthToExistingAccount(existing, provider, providerId) {
  const providerField = provider === 'google' ? 'googleId' : 'facebookId';
  const isUnverifiedLocal = !existing.emailVerified && Boolean(existing.passwordHash);
  await userRepository.linkOAuthAccount(existing._id, {
    providerField,
    providerId,
    emailVerified: true,
    authProvider: isUnverifiedLocal ? provider : undefined,
    clearPassword: isUnverifiedLocal,
  });
  if (isUnverifiedLocal) {
    await sessionRepository.revokeAllForUser(existing._id, 'inactive');
    delete existing.passwordHash;
    existing.authProvider = provider;
  }
  existing[providerField] = providerId;
  existing.emailVerified = true;
  existing.hasRealEmail = true;
  return existing;
}


/** Best-effort query for account-deletion cleanup: a failed lookup
 * must never block the deletion itself. */
async function cleanupRows(query) {
  try {
    return (await query) || [];
  } catch (err) {
    logger.warn('Account deletion cleanup lookup failed:', err.message);
    return [];
  }
}

/** Decrement a denormalized counter, floored at 0 (drift-safe). */
async function decrementCounter(Model, id, field, amount) {
  if (!id || !amount) return;
  const result = await Model.updateOne(
    { _id: id, [field]: { $gte: amount } },
    { $inc: { [field]: -amount } }
  ).catch(() => null);
  if (result && !result.modifiedCount && amount > 1) {
    await Model.updateOne(
      { _id: id, [field]: { $gt: 0, $lt: amount } },
      { $set: { [field]: 0 } }
    ).catch(() => {});
  }
}

function tallyBy(rows, keyOf) {
  const map = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (key == null) continue;
    map.set(String(key), (map.get(String(key)) || 0) + 1);
  }
  return map;
}

/**
 * Relational cleanup that must happen BEFORE the bulk deletes in
 * deleteOwnAccount (it reads rows the bulk step removes):
 * - BookReview cover Cloudinary ids (guarded to the reviews folder)
 * - community groups: ownership transfers to the oldest active
 *   admin, else oldest active member; with no successor the group
 *   is soft-deleted (posts too, authors' postsCount adjusted,
 *   cover queued for Cloudinary deletion) and every membership row
 *   removed; non-owner memberships are removed + memberCount fixed
 * - Messenger conversations: last-admin transfer to the oldest
 *   remaining participant before participation rows are deleted
 * - Follow counters on the other members, both directions
 * - reactionsReceived / commentCount / replyCount / totalReactions /
 *   reactionCounts / comment reactionCount adjustments for the
 *   posts, comments and reactions about to be soft-/hard-deleted
 * Returns { cloudinaryPublicIds, transferredGroups, deletedGroups,
 * transferredConversations }.
 */
export async function cleanupDeletedAccountRelations(userId, now = new Date()) {
  const me = String(userId);
  const cloudinaryPublicIds = [];
  let transferredGroups = 0;
  let deletedGroups = 0;
  let transferredConversations = 0;

  const [
    reviews,
    follows,
    myPosts,
    myComments,
    myPostReactions,
    myCommentReactions,
    memberships,
    participations,
  ] = await Promise.all([
    cleanupRows(
      BookReview.find({ authorId: userId }).select('+coverPublicId').lean()
    ),
    cleanupRows(
      Follow.find({ $or: [{ followerId: userId }, { followingId: userId }] })
        .select('followerId followingId')
        .lean()
    ),
    cleanupRows(Post.find({ authorId: userId, deletedAt: null }).select('_id status').lean()),
    cleanupRows(
      Comment.find({ authorId: userId, deletedAt: null })
        .select('_id postId parentCommentId')
        .lean()
    ),
    cleanupRows(Reaction.find({ userId }).select('postId type').lean()),
    cleanupRows(CommentReaction.find({ userId }).select('commentId').lean()),
    cleanupRows(CommunityGroupMember.find({ user: userId }).lean()),
    cleanupRows(
      ConversationParticipant.find({ userId, leftAt: null })
        .select('conversationId role createdAt')
        .lean()
    ),
  ]);

  for (const review of reviews) {
    if (/^pathshala-cbs\/reviews\/[A-Za-z0-9_\/-]+$/.test(review.coverPublicId || '')) {
      cloudinaryPublicIds.push(review.coverPublicId);
    }
  }

  // --- Community groups -------------------------------------------------
  for (const membership of memberships) {
    try {
      const group = await cleanupRows(
        CommunityGroup.findOne({ _id: membership.group, deletedAt: null })
          .select('+coverPublicId owner memberCount')
          .lean()
      ).then((row) => (Array.isArray(row) ? row[0] : row));
      if (!group) {
        await CommunityGroupMember.deleteOne({ _id: membership._id }).catch(() => {});
        continue;
      }
      const isOwner =
        membership.role === 'owner' || String(group.owner?._id || group.owner) === me;
      if (!isOwner) {
        await CommunityGroupMember.deleteOne({ _id: membership._id }).catch(() => {});
        if (membership.status === 'active') {
          const memberCount = await CommunityGroupMember.countDocuments({
            group: group._id,
            status: 'active',
          }).catch(() => Math.max(0, (group.memberCount || 1) - 1));
          await CommunityGroup.updateOne(
            { _id: group._id },
            { $set: { memberCount } }
          ).catch(() => {});
        }
        continue;
      }
      const successors = await cleanupRows(
        CommunityGroupMember.find({
          group: group._id,
          status: 'active',
          user: { $ne: userId },
        })
          .sort({ joinedAt: 1, createdAt: 1, _id: 1 })
          .lean()
      );
      // Oldest admin first, then oldest moderator/member.
      const successor =
        successors.find((m) => m.role === 'admin') ||
        successors.find((m) => m.role === 'moderator') ||
        successors[0] ||
        null;
      if (successor) {
        await CommunityGroupMember.updateOne(
          { _id: successor._id },
          { $set: { role: 'owner' } }
        );
        await CommunityGroupMember.deleteOne({ _id: membership._id }).catch(() => {});
        const memberCount = await CommunityGroupMember.countDocuments({
          group: group._id,
          status: 'active',
        }).catch(() => Math.max(0, (group.memberCount || 1) - 1));
        await CommunityGroup.updateOne(
          { _id: group._id },
          { $set: { owner: successor.user?._id || successor.user, memberCount } }
        );
        transferredGroups += 1;
      } else {
        // No successor: soft-delete the group and its posts (mirrors
        // communityGroupService.softDeleteGroup), drop all memberships.
        const groupPosts = await cleanupRows(
          Post.find({ groupId: group._id, status: 'published', deletedAt: null })
            .select('authorId')
            .lean()
        );
        await Post.updateMany(
          { groupId: group._id, deletedAt: null },
          { $set: { deletedAt: now, pinnedInGroup: false } }
        ).catch(() => {});
        await CommunityGroup.updateOne(
          { _id: group._id },
          { $set: { deletedAt: now, memberCount: 0 } }
        ).catch(() => {});
        await CommunityGroupMember.deleteMany({ group: group._id }).catch(() => {});
        await Promise.allSettled(
          [...tallyBy(groupPosts, (post) => post.authorId?._id || post.authorId)].map(
            ([authorId, count]) => adjustUserStat(authorId, 'postsCount', -count)
          )
        );
        if (
          /^pathshala-cbs\/community-groups\/[A-Za-z0-9_\/-]+$/.test(
            group.coverPublicId || ''
          )
        ) {
          cloudinaryPublicIds.push(group.coverPublicId);
        }
        deletedGroups += 1;
      }
    } catch (err) {
      logger.warn('Account deletion group cleanup failed:', err.message);
    }
  }

  // --- Messenger conversation admin transfer ----------------------------
  for (const participation of participations) {
    if (participation.role !== 'admin') continue;
    try {
      const otherAdmins = await ConversationParticipant.countDocuments({
        conversationId: participation.conversationId,
        role: 'admin',
        leftAt: null,
        userId: { $ne: userId },
      }).catch(() => 1);
      if (otherAdmins > 0) continue;
      const oldest = await cleanupRows(
        ConversationParticipant.findOne({
          conversationId: participation.conversationId,
          leftAt: null,
          userId: { $ne: userId },
        })
          .sort({ createdAt: 1, _id: 1 })
          .select('userId')
          .lean()
      ).then((row) => (Array.isArray(row) ? row[0] : row));
      if (oldest) {
        await ConversationParticipant.updateOne(
          { _id: oldest._id },
          { $set: { role: 'admin' } }
        );
        transferredConversations += 1;
      }
    } catch (err) {
      logger.warn('Account deletion conversation cleanup failed:', err.message);
    }
  }

  // --- Follow counters (other members, both directions) -----------------
  const followAdjustments = [];
  for (const row of follows) {
    if (String(row.followerId) === me && String(row.followingId) !== me) {
      followAdjustments.push(adjustUserStat(row.followingId, 'followersCount', -1));
    } else if (String(row.followingId) === me && String(row.followerId) !== me) {
      followAdjustments.push(adjustUserStat(row.followerId, 'followingCount', -1));
    }
  }

  // --- Post/comment/reaction counters -----------------------------------
  const publishedPostIds = myPosts
    .filter((post) => post.status === 'published')
    .map((post) => post._id);
  const myCommentIds = myComments.map((comment) => comment._id);
  const reactedPostIds = [...new Set(myPostReactions.map((r) => String(r.postId)))];
  const reactedCommentIds = [
    ...new Set(myCommentReactions.map((r) => String(r.commentId))),
  ];
  const [
    reactionsOnMyPosts,
    reactionsOnMyComments,
    reactedPosts,
    reactedComments,
  ] = await Promise.all([
    publishedPostIds.length
      ? cleanupRows(
          Reaction.find({ postId: { $in: publishedPostIds } })
            .select('postId userId')
            .lean()
        )
      : [],
    myCommentIds.length
      ? cleanupRows(
          CommentReaction.find({ commentId: { $in: myCommentIds } })
            .select('commentId userId')
            .lean()
        )
      : [],
    reactedPostIds.length
      ? cleanupRows(
          Post.find({ _id: { $in: reactedPostIds } })
            .select('authorId status deletedAt')
            .lean()
        )
      : [],
    reactedCommentIds.length
      ? cleanupRows(
          Comment.find({ _id: { $in: reactedCommentIds } })
            .select('authorId deletedAt')
            .lean()
        )
      : [],
  ]);

  const counterJobs = [...followAdjustments];
  // My own stats (anonymized row keeps no inflated counters).
  counterJobs.push(adjustUserStat(userId, 'postsCount', -publishedPostIds.length));
  counterJobs.push(adjustUserStat(userId, 'commentsCount', -myComments.length));
  const reactionsReceivedByMe =
    reactionsOnMyPosts.filter((r) => String(r.userId) !== me).length +
    reactionsOnMyComments.filter((r) => String(r.userId) !== me).length;
  counterJobs.push(adjustReactionsReceived(userId, -reactionsReceivedByMe));

  // My soft-deleted comments stop counting on their posts/parents.
  for (const [postId, count] of tallyBy(myComments, (c) => c.postId)) {
    counterJobs.push(decrementCounter(Post, postId, 'commentCount', count));
  }
  for (const [parentId, count] of tallyBy(
    myComments.filter((c) => c.parentCommentId),
    (c) => c.parentCommentId
  )) {
    counterJobs.push(decrementCounter(Comment, parentId, 'replyCount', count));
  }

  // Reactions I left are hard-deleted: target counts + authors drop.
  const reactedPostById = new Map(reactedPosts.map((post) => [String(post._id), post]));
  for (const [postId, count] of tallyBy(myPostReactions, (r) => r.postId)) {
    counterJobs.push(decrementCounter(Post, postId, 'totalReactions', count));
  }
  for (const [key, count] of tallyBy(
    myPostReactions,
    (r) => `${r.postId}:${r.type || 'like'}`
  )) {
    const [postId, type] = key.split(':');
    counterJobs.push(decrementCounter(Post, postId, `reactionCounts.${type}`, count));
  }
  const postReactionAuthorTally = tallyBy(
    myPostReactions.filter((r) => {
      const post = reactedPostById.get(String(r.postId));
      return (
        post &&
        post.status === 'published' &&
        !post.deletedAt &&
        String(post.authorId?._id || post.authorId) !== me
      );
    }),
    (r) => reactedPostById.get(String(r.postId)).authorId?._id ||
      reactedPostById.get(String(r.postId)).authorId
  );
  for (const [authorId, count] of postReactionAuthorTally) {
    counterJobs.push(adjustReactionsReceived(authorId, -count));
  }
  const reactedCommentById = new Map(
    reactedComments.map((comment) => [String(comment._id), comment])
  );
  for (const [commentId, count] of tallyBy(myCommentReactions, (r) => r.commentId)) {
    counterJobs.push(decrementCounter(Comment, commentId, 'reactionCount', count));
  }
  const commentReactionAuthorTally = tallyBy(
    myCommentReactions.filter((r) => {
      const comment = reactedCommentById.get(String(r.commentId));
      return (
        comment &&
        !comment.deletedAt &&
        String(comment.authorId?._id || comment.authorId) !== me
      );
    }),
    (r) => reactedCommentById.get(String(r.commentId)).authorId?._id ||
      reactedCommentById.get(String(r.commentId)).authorId
  );
  for (const [authorId, count] of commentReactionAuthorTally) {
    counterJobs.push(adjustReactionsReceived(authorId, -count));
  }
  await Promise.allSettled(counterJobs);

  return { cloudinaryPublicIds, transferredGroups, deletedGroups, transferredConversations };
}

export const authService = {
  async loginWithGoogle({ idToken, userAgent, ipAddress }) {
    const googleProfile = await verifyGoogleIdToken(idToken);

    let user = await userRepository.findByGoogleId(googleProfile.googleId);
    let isNewUser = false;

    if (!user) {
      const existingByEmail = await userRepository.findByEmailForLogin(googleProfile.email);
      if (existingByEmail) {
        if (existingByEmail.googleId && existingByEmail.googleId !== googleProfile.googleId) {
          throw ApiError.conflict('This email is already linked to another Google account');
        }
        // Only auto-link on a provider-verified email; an unverified
        // Google email must not claim an existing account.
        if (!googleProfile.emailVerified && !existingByEmail.googleId) {
          throw ApiError.conflict(
            'An account with this email already exists. Sign in with your password first.',
            'EMAIL_EXISTS'
          );
        }
        user = existingByEmail.googleId
          ? existingByEmail
          : await linkOAuthToExistingAccount(existingByEmail, 'google', googleProfile.googleId);
      } else {
        const username = await generateUniqueUsername(googleProfile.email.split('@')[0]);
        const created = await userRepository.createUser({
          fullName: googleProfile.fullName,
          username,
          email: googleProfile.email,
          emailVerified: googleProfile.emailVerified,
          hasRealEmail: true,
          authProvider: 'google',
          googleId: googleProfile.googleId,
          avatarUrl: googleProfile.avatarUrl,
          role: ROLES.MEMBER,
          status: MEMBER_STATUS.ACTIVE,
          onboardingCompleted: false,
        });
        user = created.toObject();
        isNewUser = true;
      }
    }

    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);

    return {
      user: toSafeAuthUser(user),
      isNewUser,
      tokens,
    };
  },

  async loginWithFacebook({ accessToken, userAgent, ipAddress }) {
    const fbProfile = await verifyFacebookAccessToken(accessToken);
    return this.loginWithFacebookProfile(fbProfile, { userAgent, ipAddress });
  },

  /** OAuth dialog redirect flow: code -> token (app secret, server-side) -> profile. */
  async loginWithFacebookCode({ code, redirectUri, userAgent, ipAddress }) {
    const fbProfile = await exchangeFacebookCode(code, redirectUri);
    return this.loginWithFacebookProfile(fbProfile, { userAgent, ipAddress });
  },

  async loginWithFacebookProfile(fbProfile, { userAgent, ipAddress }) {

    let user = await userRepository.findByFacebookId(fbProfile.facebookId);
    let isNewUser = false;

    if (!user) {
      // No email permission: skip email linking, create with placeholder below.
      const existingByEmail = fbProfile.email
        ? await userRepository.findByEmailForLogin(fbProfile.email)
        : null;
      if (existingByEmail) {
        if (existingByEmail.facebookId && existingByEmail.facebookId !== fbProfile.facebookId) {
          throw ApiError.conflict('This email is already linked to another Facebook account');
        }
        // Graph only returns a confirmed email, so linking is safe —
        // with the pre-account-takeover guard for unverified locals.
        user = existingByEmail.facebookId
          ? existingByEmail
          : await linkOAuthToExistingAccount(existingByEmail, 'facebook', fbProfile.facebookId);
      } else {
        const email = fbProfile.email || `fb_${fbProfile.facebookId}@facebook.pathshala.local`;
        const username = await generateUniqueUsername(
          fbProfile.email ? fbProfile.email.split('@')[0] : fbProfile.fullName
        );
        const created = await userRepository.createUser({
          fullName: fbProfile.fullName,
          username,
          email,
          emailVerified: fbProfile.email ? fbProfile.emailVerified : false,
          hasRealEmail: Boolean(fbProfile.email),
          authProvider: 'facebook',
          facebookId: fbProfile.facebookId,
          avatarUrl: fbProfile.avatarUrl,
          role: ROLES.MEMBER,
          status: MEMBER_STATUS.ACTIVE,
          onboardingCompleted: false,
        });
        user = created.toObject();
        isNewUser = true;
      }
    }

    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);

    return { user: toSafeAuthUser(user), isNewUser, tokens };
  },

  async registerWithPassword({ fullName, email, password, acceptGuidelines, userAgent, ipAddress }) {
    if (!acceptGuidelines) {
      throw ApiError.badRequest('Community guidelines must be accepted', null, 'GUIDELINES_REQUIRED');
    }

    const normalizedEmail = email.toLowerCase();
    const existing = await userRepository.findByEmailForLogin(normalizedEmail);
    if (existing) {
      throw ApiError.conflict('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const username = await generateUniqueUsername(normalizedEmail.split('@')[0]);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const created = await userRepository.createUser({
      fullName,
      username,
      email: normalizedEmail,
      emailVerified: false,
      hasRealEmail: true,
      authProvider: 'local',
      passwordHash,
      role: ROLES.MEMBER,
      status: MEMBER_STATUS.ACTIVE,
      onboardingCompleted: false,
      acceptedGuidelinesAt: new Date(),
    });

    const user = created.toObject();
    const tokens = await issueSession(user, { userAgent, ipAddress });

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async loginWithPassword({ email, password, userAgent, ipAddress }) {
    const user = await userRepository.findByEmailForLogin(email);
    // Always run a bcrypt compare (dummy hash when there is no usable
    // credential) so timing does not reveal registered emails.
    const match = await bcrypt.compare(password, user?.passwordHash || DUMMY_PASSWORD_HASH);
    if (!user || !user.passwordHash || !match) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async rotateRefreshToken({ rawRefreshToken, userAgent, ipAddress }) {
    if (!rawRefreshToken) {
      throw ApiError.unauthorized('Refresh token missing', 'REFRESH_MISSING');
    }

    const tokenHash = sha256(rawRefreshToken);
    // Atomic claim: exactly one concurrent refresh wins rotation.
    const claimedSession = await sessionRepository.claimActiveByTokenHash(tokenHash);

    let session = claimedSession;
    if (!session) {
      const oldSession = await sessionRepository.findAnyByTokenHash(tokenHash);
      const rotatedRecently =
        oldSession?.isRevoked &&
        oldSession.revokeReason === 'rotated' &&
        oldSession.revokedAt &&
        Date.now() - new Date(oldSession.revokedAt).getTime() <= REFRESH_GRACE_MS &&
        new Date(oldSession.expiresAt).getTime() > Date.now();
      if (rotatedRecently) {
        // Concurrent tab lost the claim race — not token theft. Allow
        // rotation while the family still has a live successor.
        const successor = await findSuccessorWithRetry(oldSession.tokenFamily);
        if (successor) session = oldSession;
      }
      if (!session) {
        // Genuine reuse of a revoked/expired token: kill the family.
        if (oldSession?.tokenFamily) {
          await sessionRepository.revokeFamily(oldSession.tokenFamily, 'reuse');
        }
        throw ApiError.unauthorized('Invalid or expired refresh session', 'REFRESH_INVALID');
      }
    }

    const user = await userRepository.findByIdPublic(session.userId);
    if (!user || user.status === MEMBER_STATUS.BANNED || user.status === MEMBER_STATUS.SUSPENDED) {
      await sessionRepository.revokeFamily(session.tokenFamily, 'inactive');
      throw ApiError.unauthorized('Account is no longer active', 'ACCOUNT_INACTIVE');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress }, session.tokenFamily);

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async logout({ rawRefreshToken }) {
    if (!rawRefreshToken) return;
    const tokenHash = sha256(rawRefreshToken);
    const existing = await sessionRepository.findAnyByTokenHash(tokenHash);
    if (existing && !existing.isRevoked) {
      await sessionRepository.revokeById(existing._id, 'logout');
    }
  },

  /** Revoke every session of the user (all devices, including this one). */
  async logoutAll(userId) {
    const result = await sessionRepository.revokeAllForUser(userId, 'logout_all');
    disconnectUserSockets(userId, 'logout_all');
    return { revokedCount: result?.modifiedCount ?? 0 };
  },

  /** Active sessions for Settings; token hashes never leave the server. */
  async listSessions(userId, rawRefreshToken = '') {
    const sessions = await sessionRepository.listActiveForUser(userId);
    const currentHash = rawRefreshToken ? sha256(rawRefreshToken) : null;
    return sessions.map((session) => ({
      id: String(session._id),
      userAgent: session.userAgent || '',
      ipAddress: session.ipAddress || '',
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      isCurrent: Boolean(currentHash && session.refreshTokenHash === currentHash),
    }));
  },


  /**
   * Forgot password: always resolves the same way whether or not the
   * email exists (no account enumeration). When a local-password
   * account with a real email exists, a single-use token is stored
   * hashed with a 60-minute expiry and emailed IF SMTP is configured.
   * Without SMTP no email is sent and none is claimed — the generic
   * response is identical either way.
   */
  async requestPasswordReset({ email }) {
    const user = await userRepository.findByEmailForLogin(email);
    if (!user || !user.passwordHash || user.hasRealEmail === false) {
      return { accepted: true, emailSent: false };
    }
    if (user.status === MEMBER_STATUS.BANNED) {
      return { accepted: true, emailSent: false };
    }
    const rawToken = randomToken(48);
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordResetTokenHash: sha256(rawToken),
          passwordResetExpiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
      }
    );
    const appUrl = (env.APP_URL || env.clientOrigins[0] || 'http://localhost:5173').replace(/\/$/, '');
    const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
    const { subject, text } = passwordResetEmail({
      resetUrl,
      expiresMinutes: Math.round(PASSWORD_RESET_TTL_MS / 60000),
    });
    const result = await sendMail({ to: user.email, subject, text });
    if (!result.sent) {
      logger.warn(
        `Password reset token created but email not sent (${result.reason}); ` +
          'configure SMTP_HOST/SMTP_USER/SMTP_PASS/MAIL_FROM to enable delivery'
      );
    }
    return { accepted: true, emailSent: result.sent, mailConfigured: isMailConfigured() };
  },

  /** Redeem a reset token: single-use, expiring, revokes all sessions. */
  async resetPassword({ token, password }) {
    const tokenHash = sha256(token);
    const user = await User.findOne({
      passwordResetTokenHash: tokenHash,
      passwordResetExpiresAt: { $gt: new Date() },
      deletedAt: null,
    })
      .select('+passwordResetTokenHash +passwordResetExpiresAt')
      .lean();
    if (!user) {
      throw ApiError.badRequest(
        'This reset link is invalid or has expired. Request a new one.',
        null,
        'RESET_TOKEN_INVALID'
      );
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    // Claim the token atomically so it cannot be redeemed twice.
    const claimed = await User.findOneAndUpdate(
      { _id: user._id, passwordResetTokenHash: tokenHash },
      {
        $set: { passwordHash, emailVerified: true },
        $unset: { passwordResetTokenHash: '', passwordResetExpiresAt: '' },
      },
      { new: true }
    ).lean();
    if (!claimed) {
      throw ApiError.badRequest(
        'This reset link is invalid or has expired. Request a new one.',
        null,
        'RESET_TOKEN_INVALID'
      );
    }
    await sessionRepository.revokeAllForUser(user._id, 'password_reset');
    disconnectUserSockets(user._id, 'password_reset');
    return { reset: true };
  },

  /** Change password (signed in): proves current, revokes other sessions. */
  async changePassword(userId, { currentPassword, newPassword }) {
    const user = await User.findOne({ _id: userId, deletedAt: null })
      .select('+passwordHash')
      .lean();
    if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    if (!user.passwordHash) {
      throw ApiError.badRequest(
        'This account signs in with Google/Facebook and has no password to change.',
        null,
        'NO_PASSWORD_SET'
      );
    }
    const match = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!match) {
      throw ApiError.unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw ApiError.badRequest(
        'New password must be different from the current password',
        null,
        'PASSWORD_UNCHANGED'
      );
    }
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await User.updateOne(
      { _id: userId },
      {
        $set: { passwordHash },
        $unset: { passwordResetTokenHash: '', passwordResetExpiresAt: '' },
      }
    );
    // Every existing session dies; the client signs in again with the
    // new password (simplest correct behaviour across devices).
    await sessionRepository.revokeAllForUser(userId, 'password_change');
    disconnectUserSockets(userId, 'password_change');
    return { changed: true };
  },

  /**
   * Self-service account deletion (soft-delete + cleanup):
   * - proves the password when the account has one
   * - revokes every session, wipes credentials/provider ids/reset token
   * - anonymizes profile fields, soft-deletes own posts/comments/
   *   reviews, marks own messages deleted-for-all
   * - deletes follows/blocks/bookmarks/reactions/notifications/
   *   reading lists/challenge participations (counters decremented
   *   on the other members too; see cleanupDeletedAccountRelations)
   * - transfers community-group ownership / Messenger adminship,
   *   soft-deleting ownerless groups with no successor
   * - deletes Cloudinary avatar/cover + post media + review covers,
   *   wipes the stored
   *   Google Drive tokens (files in the member's own Drive are theirs
   *   and are not touched)
   * The user row stays soft-deleted so other members' threads and
   * moderation history keep a stable (anonymized) author reference.
   */
  async deleteOwnAccount(userId, { password = '' } = {}) {
    const user = await User.findOne({ _id: userId, deletedAt: null })
      .select('+passwordHash +avatarPublicId +coverPublicId')
      .lean();
    if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    if (user.role === ROLES.SUPER_ADMIN) {
      throw ApiError.forbidden(
        'The super admin account cannot be deleted from settings. Transfer the role first.',
        'SUPER_ADMIN_DELETE_BLOCKED'
      );
    }
    if (user.passwordHash) {
      const match = password
        ? await bcrypt.compare(password, user.passwordHash)
        : false;
      if (!match) {
        throw ApiError.unauthorized('Password is incorrect', 'INVALID_CREDENTIALS');
      }
    }

    const now = new Date();
    const participations = await ChallengeParticipation.find({ userId })
      .select('challengeId')
      .lean();
    const postMedia = await PostMedia.find({ ownerId: userId })
      .select('providerFileId')
      .lean();
    // Transfers/counters/review-cover ids must be read before the
    // bulk deletes below remove the rows they are computed from.
    const relational = await cleanupDeletedAccountRelations(userId, now);

    await Promise.allSettled([
      sessionRepository.revokeAllForUser(userId, 'account_deleted'),
      Post.updateMany({ authorId: userId, deletedAt: null }, { $set: { deletedAt: now } }),
      Comment.updateMany({ authorId: userId, deletedAt: null }, { $set: { deletedAt: now } }),
      BookReview.updateMany({ authorId: userId, deletedAt: null }, { $set: { deletedAt: now } }),
      Message.updateMany(
        { senderId: userId, deletedForAllAt: null },
        { $set: { deletedForAllAt: now, content: '' } }
      ),
      Follow.deleteMany({ $or: [{ followerId: userId }, { followingId: userId }] }),
      UserBlock.deleteMany({ $or: [{ blockerId: userId }, { blockedId: userId }] }),
      Bookmark.deleteMany({ userId }),
      Reaction.deleteMany({ userId }),
      CommentReaction.deleteMany({ userId }),
      Notification.deleteMany({
        $or: [{ recipientId: userId }, { actorId: userId }, { actorIds: userId }],
      }),
      NotificationPreference.deleteMany({ userId }),
      ReadingList.deleteMany({ ownerId: userId }),
      ReadingListItem.deleteMany({ ownerId: userId }),
      ChallengeParticipation.deleteMany({ userId }),
      ConversationParticipant.deleteMany({ userId }),
      CommunityGroupMember.deleteMany({ user: userId }),
      ConnectedStorageAccount.deleteMany({ userId }),
      PostMedia.deleteMany({ ownerId: userId }),
      ...participations.map((p) =>
        CommunityChallenge.updateOne(
          { _id: p.challengeId, participantsCount: { $gt: 0 } },
          { $inc: { participantsCount: -1 } }
        )
      ),
    ]);

    // Cloudinary cleanup (avatar/cover + post photos + review covers
    // + covers of groups soft-deleted with the account), best-effort
    // and guarded to our own folder tree.
    const cloudinaryIds = [
      user.avatarPublicId,
      user.coverPublicId,
      ...postMedia.map((m) => m.providerFileId),
      ...relational.cloudinaryPublicIds,
    ].filter(
      (publicId) =>
        typeof publicId === 'string' &&
        /^pathshala-cbs\/[A-Za-z0-9_\/-]+$/.test(publicId)
    );
    await Promise.allSettled(
      [...new Set(cloudinaryIds)].map((publicId) =>
        cloudinaryProvider.deleteFile({ publicId })
      )
    );

    await User.updateOne(
      { _id: userId },
      {
        $set: {
          deletedAt: now,
          // Free the real email (unique index) so the person can
          // register again, and leave no personal data behind.
          email: `deleted_${userId}@deleted.invalid`,
          hasRealEmail: false,
          emailVerified: false,
          fullName: 'Deleted member',
          bio: '',
          location: '',
          avatarUrl: '',
          coverUrl: '',
          interests: [],
          favoriteGenres: [],
          onboardingCompleted: false,
          stats: {
            postsCount: 0,
            commentsCount: 0,
            followersCount: 0,
            followingCount: 0,
            reactionsReceived: 0,
          },
        },
        $unset: {
          passwordHash: '',
          googleId: '',
          facebookId: '',
          passwordResetTokenHash: '',
          passwordResetExpiresAt: '',
          avatarPublicId: '',
          coverPublicId: '',
          dateOfBirth: '',
        },
      }
    );
    disconnectUserSockets(userId, 'account_deleted');
    return { deleted: true };
  },


  // Android app sign-in handoff: the member signs in with Google in the
  // phone's real browser (Google rejects OAuth inside WebViews), the
  // website mints this short-lived one-time code bound to the app's
  // PKCE challenge, and the app exchanges code + verifier for a session.
  async createAppAuthCode(userId, codeChallenge) {
    const code = randomToken(32);
    await AppAuthCode.create({
      codeHash: sha256(code),
      userId,
      codeChallenge,
      expiresAt: new Date(Date.now() + 2 * 60 * 1000),
    });
    return { code, expiresInSeconds: 120 };
  },

  async exchangeAppAuthCode({ code, codeVerifier, userAgent, ipAddress }) {
    const expectedChallenge = crypto
      .createHash('sha256')
      .update(String(codeVerifier))
      .digest('base64url');
    // Atomic single-use claim: a replayed or expired code matches nothing.
    const record = await AppAuthCode.findOneAndUpdate(
      {
        codeHash: sha256(code),
        codeChallenge: expectedChallenge,
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
      { new: true }
    );
    if (!record) {
      throw ApiError.unauthorized('App sign-in code is invalid or expired', 'APP_AUTH_CODE_INVALID');
    }
    const user = await userRepository.findByIdPublic(record.userId);
    if (!user || user.deletedAt) {
      throw ApiError.unauthorized('Account not found', 'USER_NOT_FOUND');
    }
    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }
    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);
    return { user: toSafeAuthUser(user), tokens };
  },

  async getCurrentUser(userId) {
    const user = await userRepository.findByIdPublic(userId);
    if (!user) {
      throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }
    return toSafeAuthUser(user);
  },
};
