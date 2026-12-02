import express, { Application } from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { ENV } from './config/env.js';
import { apiRouter } from './routes/index.js';
import { errorHandler } from './middlewares/error.middleware.js';
import { notFoundHandler } from './middlewares/notFound.middleware.js';
import { globalApiRateLimiter } from './middlewares/rateLimit.middleware.js';
import { csrfProtection } from './middlewares/csrf.middleware.js';
import { noSqlSanitizer } from './middlewares/sanitize.middleware.js';

export const createApp = (): Application => {
  const app = express();

  // Tin cậy Reverse Proxy đầu tiên để nhận diện đúng IP thực và giao thức HTTPS
  app.set('trust proxy', 1);

  // 1. Thiết lập các tiêu đề HTTP bảo mật (cho phép nhúng ảnh & PDF đề bài qua cổng Frontend)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: false,
      contentSecurityPolicy: false,
      hsts: ENV.IS_PROD
        ? {
            maxAge: 31536000,
            includeSubDomains: true,
            preload: true,
          }
        : false,
    })
  );

  // 2. Cấu hình bảo mật CORS chuẩn cho xác thực Cookie HttpOnly & Bearer Token
  app.use(
    cors({
      origin: (origin, callback) => {
        // Cho phép các yêu cầu không có origin (ví dụ: ứng dụng di động, lệnh curl, công cụ Postman)
        if (!origin) return callback(null, true);
        const normalizedOrigin = origin.replace(/\/+$/, '');
        if (
          ENV.CORS_ORIGIN.includes(normalizedOrigin) ||
          normalizedOrigin === ENV.FRONTEND_URL ||
          !ENV.IS_PROD
        ) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Requested-With',
      ],
      exposedHeaders: [
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
        'X-RateLimit-Reset',
        'Retry-After',
      ],
    })
  );

  // 3. Phân tích Cookie HttpOnly, dữ liệu JSON Body, Nén Gzip & Chống NoSQL Injection
  app.use(cookieParser());
  app.use(compression());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(noSqlSanitizer);

  // 4. Ghi nhật ký yêu cầu HTTP (Logging)
  if (ENV.NODE_ENV !== 'test') {
    app.use(morgan(ENV.IS_PROD ? 'combined' : 'dev'));
  }

  // 5. Phục vụ tệp đính kèm tĩnh an toàn (nosniff + khóa thực thi script + bộ nhớ đệm 7 ngày)
  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  app.use(
    '/uploads',
    (req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"
      );
      if (req.query.download === '1') {
        const customName =
          typeof req.query.name === 'string' && req.query.name.trim()
            ? req.query.name.trim()
            : path.basename(req.path);
        const encoded = encodeURIComponent(customName);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encoded}`
        );
      }
      next();
    },
    express.static(uploadsDir, {
      maxAge: '7d',
      immutable: true,
      dotfiles: 'deny',
    })
  );

  // 6. Giới hạn tần suất truy cập API toàn cục & Chống tấn công CSRF
  app.use('/api', globalApiRateLimiter, csrfProtection, apiRouter);

  // 6. Xử lý các tuyến đường không tồn tại (Lỗi 404)
  app.use(notFoundHandler);

  // 7. Xử lý lỗi hệ thống tập trung toàn cục
  app.use(errorHandler);

  return app;
};
