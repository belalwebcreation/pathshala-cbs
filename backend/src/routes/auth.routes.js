import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { authRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  facebookAuthSchema,
  facebookCodeAuthSchema,
  googleAuthSchema,
  loginSchema,
  registerSchema,
} from '../validators/auth.validator.js';

const router = Router();

router.post('/google', authRateLimiter, validate(googleAuthSchema), authController.googleLogin);
router.post('/facebook', authRateLimiter, validate(facebookAuthSchema), authController.facebookLogin);
router.post('/facebook/code', authRateLimiter, validate(facebookCodeAuthSchema), authController.facebookCodeLogin);
router.post('/register', authRateLimiter, validate(registerSchema), authController.register);
router.post('/login', authRateLimiter, validate(loginSchema), authController.login);
router.post('/refresh', authRateLimiter, authController.refresh);
router.post('/logout', authController.logout);
router.get('/me', requireAuth, authController.me);

export default router;
