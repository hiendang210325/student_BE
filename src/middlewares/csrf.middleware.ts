import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { ENV } from '../config/env.js';
import { AppError } from '../utils/apiError.js';
import { generateSecureToken } from '../utils/jwt.js';

export const CSRF_COOKIE_NAME = 'csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

/**
 * Cấp mới CSRF Token theo cơ chế Double-Submit Cookie
 */
export const issueCsrfToken = (_req: Request, res: Response): string => {
  const token = generateSecureToken(24);
  const sameSitePolicy = ENV.COOKIE_SAME_SITE;
  const secureCookie = ENV.IS_PROD || sameSitePolicy === 'none';

  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // Cho phép Javascript phía Frontend đọc được để gắn vào Header X-CSRF-Token
    secure: secureCookie,
    sameSite: sameSitePolicy,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  });
  return token;
};

/**
 * Middleware chống tấn công CSRF khi xác thực bằng Cookie
 * - Bỏ qua các phương thức an toàn (GET, HEAD, OPTIONS)
 * - Bỏ qua nếu máy khách xác thực thuần bằng Authorization Bearer Header (không dùng Cookie)
 * - Khi bật CSRF_PROTECTION_ENABLED hoặc khi máy khách gửi kèm X-CSRF-Token, đối chiếu an toàn thời gian hằng số
 */
export const csrfProtection = (req: Request, _res: Response, next: NextFunction): void => {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method.toUpperCase())) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME] as string | undefined;

  // Nếu máy khách gửi kèm cả Cookie và Header CSRF, hoặc khi bật chế độ bắt buộc CSRF trong cấu hình
  const usesCookieAuth = Boolean(req.cookies?.accessToken || req.cookies?.refreshToken);
  const shouldEnforce = ENV.CSRF_PROTECTION_ENABLED && usesCookieAuth;

  if (!shouldEnforce && !headerToken) {
    return next();
  }

  if (!cookieToken || !headerToken) {
    return next(
      AppError.forbidden('Thiếu mã bảo mật chống giả mạo yêu cầu (CSRF Token).', 'CSRF_INVALID')
    );
  }

  const cookieBuffer = Buffer.from(String(cookieToken));
  const headerBuffer = Buffer.from(String(headerToken));

  if (
    cookieBuffer.length !== headerBuffer.length ||
    !crypto.timingSafeEqual(cookieBuffer, headerBuffer)
  ) {
    return next(
      AppError.forbidden('Mã bảo mật CSRF không hợp lệ hoặc đã hết hạn.', 'CSRF_MISMATCH')
    );
  }

  next();
};

