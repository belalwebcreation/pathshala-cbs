import mongoose from 'mongoose';

// One-time code that hands a browser sign-in (Google blocks OAuth in
// embedded WebViews) back to the Android app. Bound to a PKCE-style
// challenge generated inside the app, so intercepting the deep link
// alone is useless without the verifier that never leaves the phone.
const appAuthCodeSchema = new mongoose.Schema(
  {
    codeHash: { type: String, required: true, unique: true, select: false },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    codeChallenge: { type: String, required: true, maxlength: 128 },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

export const AppAuthCode = mongoose.model('AppAuthCode', appAuthCodeSchema);
