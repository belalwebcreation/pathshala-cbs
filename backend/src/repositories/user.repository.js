import { User } from '../models/User.js';

export const userRepository = {
  findByIdPublic(id) {
    return User.findOne({ _id: id, deletedAt: null }).lean();
  },

  findByIdForAuth(id) {
    return User.findOne({ _id: id, deletedAt: null })
      .select('+email +googleId +facebookId')
      .lean();
  },

  findByEmailForLogin(email) {
    return User.findOne({ email: email.toLowerCase(), deletedAt: null })
      .select('+email +passwordHash +googleId +facebookId')
      .lean();
  },

  findByGoogleId(googleId) {
    return User.findOne({ googleId, deletedAt: null })
      .select('+email +googleId')
      .lean();
  },

  findByFacebookId(facebookId) {
    return User.findOne({ facebookId, deletedAt: null })
      .select('+email +facebookId')
      .lean();
  },

  linkFacebookId(id, facebookId) {
    return User.updateOne({ _id: id }, { $set: { facebookId } });
  },

  /**
   * Link a verified OAuth identity (googleId/facebookId) to an existing
   * account found by email. When clearPassword is set (pre-account
   * takeover guard: unverified local account), the password credential
   * is removed in the same atomic update so whoever registered the
   * unverified account cannot keep logging in with that password.
   */
  linkOAuthAccount(id, { providerField, providerId, emailVerified, authProvider, clearPassword }) {
    const update = {
      $set: {
        [providerField]: providerId,
        ...(emailVerified !== undefined ? { emailVerified } : {}),
        ...(authProvider ? { authProvider } : {}),
        hasRealEmail: true,
      },
    };
    if (clearPassword) update.$unset = { passwordHash: '' };
    return User.updateOne({ _id: id }, update);
  },

  async isUsernameTaken(username) {
    const name = username.toLowerCase();
    const existing = await User.exists({
      $or: [{ username: name }, { 'usernameHistory.username': name }],
    });
    return Boolean(existing);
  },

  createUser(data) {
    return User.create(data);
  },

  updateLastSeen(id) {
    return User.updateOne({ _id: id }, { $set: { lastSeenAt: new Date() } });
  },
};
