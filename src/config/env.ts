import dotenv from 'dotenv';
import path from 'path';

// Tải các biến môi trường cấu hình từ tệp tin .env
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export const ENV = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT) || 5000,
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/quanlyhocsinh',

  // Cấu hình JWT Access Token & Refresh Token
  JWT_SECRET:
    process.env.JWT_SECRET || 'lop_van_chi_van_default_secret_key_change_in_production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '15m',
  JWT_REFRESH_SECRET:
    process.env.JWT_REFRESH_SECRET ||
    'lop_van_chi_van_default_refresh_secret_key_change_in_production',
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  JWT_REFRESH_REMEMBER_EXPIRES_IN: process.env.JWT_REFRESH_REMEMBER_EXPIRES_IN || '30d',

  // Chính sách mật khẩu & Chống Brute-force
  BCRYPT_SALT_ROUNDS: Number(process.env.BCRYPT_SALT_ROUNDS) || 12,
  MAX_LOGIN_ATTEMPTS: Number(process.env.MAX_LOGIN_ATTEMPTS) || 5,
  LOCK_TIME_MINUTES: Number(process.env.LOCK_TIME_MINUTES) || 15,

  // Chính sách OTP & Xác thực Email
  OTP_EXPIRES_MINUTES: Number(process.env.OTP_EXPIRES_MINUTES) || 10,
  EMAIL_VERIFICATION_EXPIRES_HOURS: Number(process.env.EMAIL_VERIFICATION_EXPIRES_HOURS) || 24,
  REQUIRE_EMAIL_VERIFICATION: process.env.REQUIRE_EMAIL_VERIFICATION === 'true',
  CSRF_PROTECTION_ENABLED: process.env.CSRF_PROTECTION_ENABLED === 'true',

  // Cấu hình Frontend & CORS
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000',
  CORS_ORIGIN: process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim())
    : [
        'http://localhost:3000',
        'http://localhost:3001',
        'http://localhost:5173',
        'http://127.0.0.1:3000',
        'http://127.0.0.1:3001',
        'http://127.0.0.1:5173',
      ],

  // Cấu hình gửi Email (SMTP)
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: Number(process.env.SMTP_PORT) || 587,
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || 'Lớp Văn chị Vân <no-reply@lopvanchivan.edu.vn>',

  IS_PROD: process.env.NODE_ENV === 'production',
} as const;
