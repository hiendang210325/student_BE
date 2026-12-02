import dotenv from 'dotenv';
import path from 'path';

// Tải các biến môi trường cấu hình từ tệp tin .env
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

// Ép múi giờ ứng dụng về giờ Việt Nam (Vercel/Docker mặc định chạy UTC nên lịch học, hạn nộp, điểm danh sẽ lệch 7 giờ nếu không ép)
process.env.TZ = process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';

export const ENV = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_SERVERLESS: Boolean(process.env.VERCEL),
  CRON_SECRET: (process.env.CRON_SECRET || '').trim(),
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

  // Cấu hình Frontend & CORS (tự động loại bỏ dấu '/' dư ở cuối URL để khớp chính xác Origin)
  FRONTEND_URL: (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  CORS_ORIGIN: process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    : [
        'http://localhost:3000',
        'http://localhost:3001',
        'http://localhost:5173',
        'http://127.0.0.1:3000',
        'http://127.0.0.1:3001',
        'http://127.0.0.1:5173',
      ],

  // Cho phép tự động nhận diện Cookie Cross-Site khi Frontend (Vercel) và Backend (Render/Railway) khác domain
  COOKIE_SAME_SITE: (process.env.COOKIE_SAME_SITE ||
    (process.env.NODE_ENV === 'production' ? 'none' : 'lax')) as
    | 'lax'
    | 'strict'
    | 'none',

  // Cấu hình lưu trữ đám mây Cloudinary (Hybrid: để trống sẽ tự lưu ổ đĩa Local)
  CLOUDINARY_CLOUD_NAME: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
  CLOUDINARY_API_KEY: (process.env.CLOUDINARY_API_KEY || '').trim(),
  CLOUDINARY_API_SECRET: (process.env.CLOUDINARY_API_SECRET || '').trim(),
  CLOUDINARY_FOLDER: (process.env.CLOUDINARY_FOLDER || 'lop-van-chi-van').trim(),

  // Cấu hình gửi Email (SMTP)
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: Number(process.env.SMTP_PORT) || 587,
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || 'Lớp Văn chị Vân <no-reply@lopvanchivan.edu.vn>',

  IS_PROD: process.env.NODE_ENV === 'production',
} as const;
