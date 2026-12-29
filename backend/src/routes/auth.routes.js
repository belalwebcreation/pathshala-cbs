import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import {
  authRateLimiter,
  loginRateLimiter,
  refreshRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  appAuthCodeSchema,
  appAuthExchangeSchema,
  changePasswordSchema,
  deleteAccountSchema,
  facebookAuthSchema,
  facebookCodeAuthSchema,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../validators/auth.validator.js';

const router = Router();

router.post('/google', authRateLimiter, validate(googleAuthSchema), authController.googleLogin);
router.post('/facebook', authRateLimiter, validate(facebookAuthSchema), authController.facebookLogin);
router.post('/facebook/code', authRateLimiter, validate(facebookCodeAuthSchema), authController.facebookCodeLogin);
router.post('/register', authRateLimiter, validate(registerSchema), authController.register);
router.post('/login', loginRateLimiter, validate(loginSchema), authController.login);
router.post('/refresh', refreshRateLimiter, authController.refresh);
router.post('/logout', authController.logout);
router.get('/app-login', authController.appLoginRedirect);
router.post('/app-code', requireAuth, authRateLimiter, validate(appAuthCodeSchema), authController.createAppAuthCode);
router.post('/app-code/exchange', authRateLimiter, validate(appAuthExchangeSchema), authController.exchangeAppAuthCode);
router.get('/me', requireAuth, authController.me);
router.get('/sessions', requireAuth, authController.sessions);
router.post('/logout-all', requireAuth, authController.logoutAll);
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', authRateLimiter, validate(resetPasswordSchema), authController.resetPassword);
router.post('/change-password', requireAuth, authRateLimiter, validate(changePasswordSchema), authController.changePassword);
router.delete('/account', requireAuth, authRateLimiter, validate(deleteAccountSchema), authController.deleteAccount);

export default router;
