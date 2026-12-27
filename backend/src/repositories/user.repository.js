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

  async isUsernameTaken(username) {
    const existing = await User.exists({ username: username.toLowerCase() });
    return Boolean(existing);
  },

  createUser(data) {
    return User.create(data);
  },

  updateLastSeen(id) {
    return User.updateOne({ _id: id }, { $set: { lastSeenAt: new Date() } });
  },
};
