import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import { ENV } from '../config/env.js';
import { AppRole } from '../config/constants.js';

export interface JwtUserPayload {
  userId: string;
  username: string;
  email: string;
  studentCode?: string | null;
  role: AppRole;
  sessionId?: string;
  iat?: number;
  exp?: number;
}

export interface JwtRefreshPayload {
  userId: string;
  familyId: string;
  tokenId: string;
  rememberMe?: boolean;
  iat?: number;
  exp?: number;
}

/**
 * Chuyển đổi chuỗi thời gian (ví dụ: '15m', '7d', '30d', '1h') sang mili-giây (ms)
 */
export const parseDurationToMs = (duration: string | number): number => {
  if (typeof duration === 'number') {
    return duration * 1000;
  }
  const match = duration.trim().match(/^(\d+)\s*(s|m|h|d)$/i);
  if (!match) {
    return 15 * 60 * 1000; // Mặc định 15 phút
  }
  const value = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 's':
      return value * 1000;
    case 'm':
      return value * 60 * 1000;
    case 'h':
      return value * 60 * 60 * 1000;
    case 'd':
      return value * 24 * 60 * 60 * 1000;
    default:
      return 15 * 60 * 1000;
  }
};

/**
 * Ký và tạo mới Access Token (ngắn hạn, mặc định 15m)
 */
export const signAccessToken = (
  payload: JwtUserPayload,
  expiresIn: string | number = ENV.JWT_EXPIRES_IN
): string => {
  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, ENV.JWT_SECRET, options);
};

/**
 * Xác thực và giải mã Access Token
 */
export const verifyAccessToken = (token: string): JwtUserPayload => {
  return jwt.verify(token, ENV.JWT_SECRET) as JwtUserPayload;
};

/**
 * Ký và tạo mới Refresh Token (dài hạn, 7d hoặc 30d nếu chọn Ghi nhớ đăng nhập)
 */
export const signRefreshToken = (
  payload: JwtRefreshPayload,
  rememberMe = false
): { token: string; expiresAt: Date; maxAgeMs: number } => {
  const expiresIn = rememberMe
    ? ENV.JWT_REFRESH_REMEMBER_EXPIRES_IN
    : ENV.JWT_REFRESH_EXPIRES_IN;
  const maxAgeMs = parseDurationToMs(expiresIn);
  const expiresAt = new Date(Date.now() + maxAgeMs);

  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };
  const token = jwt.sign(payload, ENV.JWT_REFRESH_SECRET, options);

  return { token, expiresAt, maxAgeMs };
};

/**
 * Xác thực và giải mã Refresh Token
 */
export const verifyRefreshToken = (token: string): JwtRefreshPayload => {
  return jwt.verify(token, ENV.JWT_REFRESH_SECRET) as JwtRefreshPayload;
};

/**
 * Băm một chiều SHA-256 cho Refresh Token, Reset Token hoặc mã OTP trước khi lưu vào DB
 */
export const hashToken = (rawToken: string): string => {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
};

/**
 * Sinh chuỗi ngẫu nhiên mật mã học an toàn (dùng cho Reset Token, Verification Token, CSRF Token)
 */
export const generateSecureToken = (bytes = 32): string => {
  return crypto.randomBytes(bytes).toString('hex');
};

/**
 * Sinh mã OTP 6 chữ số ngẫu nhiên an toàn mật mã học
 */
export const generateNumericOtp = (): string => {
  return String(crypto.randomInt(100000, 1000000));
};

/**
 * Phân tích chuỗi User-Agent thành tên thiết bị/trình duyệt thân thiện
 */
export const parseUserAgent = (ua?: string): string => {
  if (!ua) return 'Thiết bị không xác định';
  let browser = 'Trình duyệt Web';
  let os = 'Hệ điều hành không rõ';

  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Apple Safari';
  else if (/PostmanRuntime/i.test(ua)) browser = 'Postman API Client';
  else if (/curl\//i.test(ua)) browser = 'cURL CLI';

  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} trên ${os}`;
};

// Giữ bí danh tương thích ngược
export const signToken = signAccessToken;
export const verifyToken = verifyAccessToken;
