import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/apiError.js';

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  message?: string;
  keyPrefix?: string;
}

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const stores = new Map<string, RateLimitRecord>();

// Định kỳ dọn dẹp các bản ghi Rate Limit đã hết hạn mỗi 5 phút để giải phóng bộ nhớ
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of stores.entries()) {
    if (now >= record.resetTime) {
      stores.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

/**
 * Lấy địa chỉ IP thực của máy khách (hỗ trợ cả trường hợp đứng sau Reverse Proxy / Load Balancer)
 */
export const getClientIp = (req: Request): string => {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown-ip';
};

/**
 * Tạo Middleware giới hạn tần suất gửi yêu cầu (Chống Brute-force & DDoS)
 */
export const createRateLimiter = (options: RateLimitOptions) => {
  const {
    windowMs,
    maxRequests,
    message = 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.',
    keyPrefix = 'global',
  } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();

    let record = stores.get(key);
    if (!record || now >= record.resetTime) {
      record = {
        count: 1,
        resetTime: now + windowMs,
      };
      stores.set(key, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, maxRequests - record.count);
    const retryAfterSeconds = Math.ceil((record.resetTime - now) / 1000);

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(record.resetTime / 1000)));

    if (record.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return next(
        AppError.tooManyRequests(message, {
          retryAfterSeconds,
        })
      );
    }

    next();
  };
};

/**
 * Giới hạn tần suất đăng nhập (Tối đa 10 lần / 15 phút trên mỗi địa chỉ IP)
 */
export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth_login',
  message:
    'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi 15 phút trước khi thử lại.',
});

/**
 * Giới hạn tần suất yêu cầu gửi OTP / Đặt lại mật khẩu / Xác thực Email (Tối đa 5 lần / 15 phút)
 */
export const otpRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  keyPrefix: 'auth_otp',
  message:
    'Bạn đã yêu cầu gửi mã xác thực quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});

/**
 * Giới hạn tần suất chung cho toàn bộ API (Tối đa 1.200 yêu cầu / 15 phút trên mỗi IP — phù hợp môi trường lớp học dùng chung mạng Wifi)
 */
export const globalApiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 1200,
  keyPrefix: 'api_global',
  message: 'Hệ thống nhận thấy lưu lượng truy cập bất thường từ địa chỉ IP của bạn. Vui lòng thử lại sau.',
});

