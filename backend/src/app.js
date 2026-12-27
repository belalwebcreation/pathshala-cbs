import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { getHealthStatus } from './controllers/health.controller.js';
import {
  errorHandler,
  notFoundHandler,
} from './middlewares/errorHandler.middleware.js';
import { globalRateLimiter } from './middlewares/rateLimit.middleware.js';
import { sanitizeRequest } from './middlewares/sanitize.middleware.js';
import v1Routes from './routes/index.js';
import { ApiError } from './utils/ApiError.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers
  app.use(helmet());

  // Explicit CORS allowlist (never combine '*' with credentials: true)
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.clientOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(ApiError.forbidden(`Origin not allowed by CORS: ${origin}`, 'CORS_BLOCKED'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // Request logging (skip noise in tests)
  if (!env.isTest) {
    app.use(morgan(env.isProduction ? 'combined' : 'dev'));
  }

  // Body parsing & cookies with explicit payload limits
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  // Rate limiting & NoSQL operator injection guard
  app.use('/api', globalRateLimiter);
  app.use(sanitizeRequest);

  // Lightweight readiness endpoint
  app.get('/api/health', getHealthStatus);

  // Versioned REST API
  app.use('/api/v1', v1Routes);

  // 404 & centralized error middleware (always last)
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
