import { User } from '../models/User.js';

export const userRepository = {
  findByIdPublic(id) {
    return User.findOne({ _id: id, deletedAt: null }).lean();
  },

  findByIdForAuth(id) {
    return User.findOne({ _id: id, deletedAt: null })
      .select('+email +googleId')
      .lean();
  },

  findByEmailForLogin(email) {
    return User.findOne({ email: email.toLowerCase(), deletedAt: null })
      .select('+email +passwordHash +googleId')
      .lean();
  },

  findByGoogleId(googleId) {
    return User.findOne({ googleId, deletedAt: null })
      .select('+email +googleId')
      .lean();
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
