import { COOKIE_NAMES } from '../constants/index.js';
import { authService } from '../services/auth.service.js';
import { clearAuthCookies, setAuthCookies } from '../services/token.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// Refresh token may arrive via body (mobile cross-site cookie fallback),
// X-Refresh-Token header (GET /auth/sessions, so isCurrent works when the
// cookie is blocked), or the httpOnly cookie. Never via query string.
export function getRawRefreshToken(req) {
  return req.body?.refreshToken || req.headers?.['x-refresh-token'] || req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN] || '';
}

function getSessionMeta(req) {
  return {
    userAgent: req.headers['user-agent'] || '',
    ipAddress: req.ip || '',
  };
}

export const authController = {
  googleLogin: asyncHandler(async (req, res) => {
    const { user, isNewUser, tokens } = await authService.loginWithGoogle({
      idToken: req.body.idToken,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(isNewUser ? 201 : 200).json({ user, isNewUser, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  facebookLogin: asyncHandler(async (req, res) => {
    const { user, isNewUser, tokens } = await authService.loginWithFacebook({
      accessToken: req.body.accessToken,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(isNewUser ? 201 : 200).json({ user, isNewUser, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  facebookCodeLogin: asyncHandler(async (req, res) => {
    const { user, isNewUser, tokens } = await authService.loginWithFacebookCode({
      code: req.body.code,
      redirectUri: req.body.redirectUri,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(isNewUser ? 201 : 200).json({ user, isNewUser, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  register: asyncHandler(async (req, res) => {
    const { user, tokens } = await authService.registerWithPassword({
      fullName: req.body.fullName,
      email: req.body.email,
      password: req.body.password,
      acceptGuidelines: req.body.acceptGuidelines,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(201).json({ user, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  login: asyncHandler(async (req, res) => {
    const { user, tokens } = await authService.loginWithPassword({
      email: req.body.email,
      password: req.body.password,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(200).json({ user, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  refresh: asyncHandler(async (req, res) => {
    const rawRefreshToken = getRawRefreshToken(req);
    const { user, tokens } = await authService.rotateRefreshToken({
      rawRefreshToken,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(200).json({ user, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  logout: asyncHandler(async (req, res) => {
    const rawRefreshToken = getRawRefreshToken(req);
    await authService.logout({ rawRefreshToken });
    clearAuthCookies(res);
    res.status(200).json({ message: 'Logged out successfully' });
  }),

  sessions: asyncHandler(async (req, res) => {
    const rawRefreshToken = getRawRefreshToken(req);
    const sessions = await authService.listSessions(req.user.id, rawRefreshToken);
    res.status(200).json({ sessions });
  }),

  logoutAll: asyncHandler(async (req, res) => {
    const { revokedCount } = await authService.logoutAll(req.user.id);
    clearAuthCookies(res);
    res.status(200).json({ message: 'Logged out from all devices', revokedCount });
  }),

  // Generic response either way: never reveals whether the email
  // exists or whether SMTP actually delivered (see auth.service).
  forgotPassword: asyncHandler(async (req, res) => {
    await authService.requestPasswordReset({ email: req.body.email });
    res.status(200).json({
      message:
        'If an account with that email exists, a password reset link has been sent.',
    });
  }),

  resetPassword: asyncHandler(async (req, res) => {
    await authService.resetPassword({
      token: req.body.token,
      password: req.body.password,
    });
    clearAuthCookies(res);
    res.status(200).json({ message: 'Password reset successful. Please sign in.' });
  }),

  changePassword: asyncHandler(async (req, res) => {
    await authService.changePassword(req.user.id, {
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    });
    clearAuthCookies(res);
    res.status(200).json({
      message: 'Password changed. Please sign in again with your new password.',
    });
  }),

  deleteAccount: asyncHandler(async (req, res) => {
    await authService.deleteOwnAccount(req.user.id, {
      password: req.body.password || '',
    });
    clearAuthCookies(res);
    res.status(200).json({ message: 'Your account has been deleted.' });
  }),

  // Entry point opened from inside the Android app: this API host is
  // external to the app, so Capacitor hands it to the system browser,
  // which then lands on the website login (Google works there).
  appLoginRedirect: asyncHandler(async (req, res) => {
    const challenge = String(req.query.challenge || '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      return res.status(400).json({ message: 'Invalid challenge' });
    }
    return res.redirect(
      302,
      `https://pathshala-cbs.pages.dev/login?app_auth=1&challenge=${encodeURIComponent(challenge)}`
    );
  }),

  createAppAuthCode: asyncHandler(async (req, res) => {
    const result = await authService.createAppAuthCode(req.user.id, req.body.codeChallenge);
    res.status(201).json(result);
  }),

  exchangeAppAuthCode: asyncHandler(async (req, res) => {
    const { user, tokens } = await authService.exchangeAppAuthCode({
      code: req.body.code,
      codeVerifier: req.body.codeVerifier,
      ...getSessionMeta(req),
    });
    setAuthCookies(res, tokens);
    res.status(200).json({ user, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  }),

  me: asyncHandler(async (req, res) => {
    const user = await authService.getCurrentUser(req.user.id);
    res.status(200).json({ user });
  }),
};
