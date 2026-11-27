import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import {
  loginSchema,
  registerSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  changePasswordSchema,
} from '../validations/auth.validation.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { uploadProfileAvatar } from '../middlewares/upload.middleware.js';
import {
  loginRateLimiter,
  otpRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { APP_ROLES } from '../config/constants.js';

const router = Router();

// 1. Lấy CSRF Token bảo vệ phiên xác thực Cookie
router.get('/csrf-token', AuthController.getCsrfToken);

// 2. Đăng nhập (Email / Username / Mã học sinh) - Có Rate Limiting chống Brute-force
router.post(
  '/login',
  loginRateLimiter,
  validateRequest(loginSchema),
  AuthController.login
);

// 3. Làm mới Access Token bằng Refresh Token (Refresh Token Rotation)
router.post('/refresh-token', AuthController.refreshToken);
router.post('/refresh', AuthController.refreshToken);

// 4. Đăng xuất thiết bị hiện tại & Thu hồi Refresh Token
router.post('/logout', AuthController.logout);

// 5. Đăng xuất khỏi toàn bộ thiết bị
router.post('/logout-all', authenticate, AuthController.logoutAllDevices);

// 6. Lấy và cập nhật thông tin người dùng hiện tại
router.get('/me', authenticate, AuthController.getCurrentUser);
router.put(
  '/profile',
  authenticate,
  uploadProfileAvatar,
  AuthController.updateProfile
);

// 7. Quản lý phiên đăng nhập trên nhiều thiết bị
router.get('/sessions', authenticate, AuthController.getActiveSessions);
router.delete(
  '/sessions/:sessionId',
  authenticate,
  AuthController.revokeSession
);

// 8. Quên mật khẩu & Đặt lại mật khẩu bằng OTP / Reset Token
router.post(
  '/forgot-password',
  otpRateLimiter,
  validateRequest(forgotPasswordSchema),
  AuthController.forgotPassword
);
router.post(
  '/verify-reset-otp',
  otpRateLimiter,
  validateRequest(verifyResetOtpSchema),
  AuthController.verifyResetOtp
);
router.post(
  '/reset-password',
  otpRateLimiter,
  validateRequest(resetPasswordSchema),
  AuthController.resetPassword
);

// 9. Xác thực địa chỉ Email & Gửi lại Email xác nhận
router.get(
  '/verify-email',
  validateRequest(verifyEmailSchema),
  AuthController.verifyEmail
);
router.post(
  '/verify-email',
  otpRateLimiter,
  validateRequest(verifyEmailSchema),
  AuthController.verifyEmail
);
router.post(
  '/resend-verification',
  otpRateLimiter,
  validateRequest(resendVerificationSchema),
  AuthController.resendVerification
);

// 10. Đổi mật khẩu khi đang đăng nhập
router.post(
  '/change-password',
  authenticate,
  validateRequest(changePasswordSchema),
  AuthController.changePassword
);

// 11. Đăng ký tài khoản mới (Chỉ Admin / Giáo viên mới được tạo tài khoản hoặc mở theo phân quyền)
router.post(
  '/register',
  authenticate,
  authorize(APP_ROLES.ADMIN),
  validateRequest(registerSchema),
  AuthController.register
);

export const authRoutes = router;
