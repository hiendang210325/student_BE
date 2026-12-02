import { Request, Response, NextFunction, CookieOptions } from 'express';
import { AuthService } from '../services/auth.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';
import { HTTP_STATUS } from '../config/constants.js';
import { ENV } from '../config/env.js';
import { getClientIp } from '../middlewares/rateLimit.middleware.js';
import { issueCsrfToken, CSRF_COOKIE_NAME } from '../middlewares/csrf.middleware.js';

export class AuthController {
  /**
   * Thiết lập bộ Cookie HttpOnly bảo mật cho Access Token và Refresh Token
   */
  private static setAuthCookies(
    req: Request,
    res: Response,
    tokens: {
      accessToken: string;
      refreshToken: string;
      accessTokenMaxAgeMs: number;
      refreshTokenMaxAgeMs: number;
    }
  ): string {
    const sameSitePolicy = ENV.COOKIE_SAME_SITE;
    const secureCookie = ENV.IS_PROD || sameSitePolicy === 'none';

    const baseCookieOptions: CookieOptions = {
      httpOnly: true,
      secure: secureCookie,
      sameSite: sameSitePolicy,
      path: '/',
    };

    res.cookie('accessToken', tokens.accessToken, {
      ...baseCookieOptions,
      maxAge: tokens.accessTokenMaxAgeMs,
    });

    res.cookie('refreshToken', tokens.refreshToken, {
      ...baseCookieOptions,
      maxAge: tokens.refreshTokenMaxAgeMs,
    });

    // Đồng thời cấp mới CSRF Token (Double-Submit Cookie)
    return issueCsrfToken(req, res);
  }

  /**
   * Xóa sạch các Cookie xác thực khi đăng xuất hoặc thu hồi phiên
   */
  private static clearAuthCookies(res: Response): void {
    const sameSitePolicy = ENV.COOKIE_SAME_SITE;
    const secureCookie = ENV.IS_PROD || sameSitePolicy === 'none';

    const clearOptions: CookieOptions = {
      httpOnly: true,
      secure: secureCookie,
      sameSite: sameSitePolicy,
      path: '/',
    };

    res.clearCookie('accessToken', clearOptions);
    res.clearCookie('refreshToken', clearOptions);
    res.clearCookie(CSRF_COOKIE_NAME, {
      httpOnly: false,
      secure: secureCookie,
      sameSite: sameSitePolicy,
      path: '/',
    });
  }

  /**
   * 1. POST /api/auth/login
   * Đăng nhập bằng Email, Tên đăng nhập hoặc Mã học sinh (HSxxxx)
   */
  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { identifier, username, email, studentCode, password, rememberMe } = req.body;
      const loginIdentifier = (identifier || username || email || studentCode || '').trim();
      const ipAddress = getClientIp(req);
      const userAgent = req.headers['user-agent'] || '';

      const result = await AuthService.login({
        identifier: loginIdentifier,
        password,
        rememberMe: Boolean(rememberMe),
        ipAddress,
        userAgent,
      });

      const csrfToken = AuthController.setAuthCookies(req, res, result.tokens);

      ApiResponseBuilder.success(
        res,
        {
          user: result.user,
          tokens: {
            accessToken: result.tokens.accessToken,
            refreshToken: result.tokens.refreshToken,
            expiresIn: result.tokens.expiresIn,
          },
          session: result.session,
          csrfToken,
          redirectTo: result.redirectTo,
        },
        'Đăng nhập thành công',
        HTTP_STATUS.OK
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 2. POST /api/auth/refresh-token (hoặc /api/auth/refresh)
   * Tự động làm mới Access Token khi hết hạn bằng Refresh Token (Cookie hoặc Body)
   */
  static async refreshToken(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const rawRefreshToken =
        req.cookies?.refreshToken ||
        req.body?.refreshToken ||
        '';
      const ipAddress = getClientIp(req);
      const userAgent = req.headers['user-agent'] || '';

      const result = await AuthService.refreshAccessToken({
        rawRefreshToken,
        ipAddress,
        userAgent,
      });

      const csrfToken = AuthController.setAuthCookies(req, res, result.tokens);

      ApiResponseBuilder.success(
        res,
        {
          user: result.user,
          tokens: {
            accessToken: result.tokens.accessToken,
            refreshToken: result.tokens.refreshToken,
            expiresIn: result.tokens.expiresIn,
          },
          session: result.session,
          csrfToken,
        },
        'Làm mới phiên đăng nhập thành công',
        HTTP_STATUS.OK
      );
    } catch (error) {
      AuthController.clearAuthCookies(res);
      next(error);
    }
  }

  /**
   * 3. POST /api/auth/logout
   * Đăng xuất khỏi thiết bị hiện tại và thu hồi Refresh Token
   */
  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
      const sessionId = req.user?.sessionId;

      await AuthService.logout(rawRefreshToken, sessionId);
      AuthController.clearAuthCookies(res);

      ApiResponseBuilder.success(res, null, 'Đăng xuất thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * 4. POST /api/auth/logout-all
   * Đăng xuất khỏi tất cả các thiết bị đang đăng nhập
   */
  static async logoutAllDevices(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({
          success: false,
          message: 'Chưa xác thực người dùng',
        });
        return;
      }

      const result = await AuthService.logoutAllDevices(userId);
      AuthController.clearAuthCookies(res);

      ApiResponseBuilder.success(
        res,
        result,
        'Đã đăng xuất và thu hồi toàn bộ phiên đăng nhập trên tất cả thiết bị'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 5. GET /api/auth/me
   * Lấy thông tin tài khoản đang đăng nhập (Duy trì đăng nhập khi tải lại trang)
   */
  static async getCurrentUser(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({
          success: false,
          message: 'Chưa đăng nhập',
        });
        return;
      }

      const user = await AuthService.getCurrentUser(userId);
      ApiResponseBuilder.success(res, user, 'Lấy thông tin người dùng thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * 6. GET /api/auth/sessions
   * Lấy danh sách các thiết bị đang đăng nhập của tài khoản hiện tại
   */
  static async getActiveSessions(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({
          success: false,
          message: 'Chưa đăng nhập',
        });
        return;
      }

      const sessions = await AuthService.getActiveSessions(userId, req.user?.sessionId);
      ApiResponseBuilder.success(
        res,
        sessions,
        'Lấy danh sách phiên đăng nhập trên các thiết bị thành công'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 7. DELETE /api/auth/sessions/:sessionId
   * Thu hồi một phiên đăng nhập trên một thiết bị cụ thể
   */
  static async revokeSession(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.userId;
      const { sessionId } = req.params;

      if (!userId) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({
          success: false,
          message: 'Chưa đăng nhập',
        });
        return;
      }

      await AuthService.revokeDeviceSession(userId, sessionId);
      ApiResponseBuilder.success(
        res,
        null,
        'Đã thu hồi phiên đăng nhập trên thiết bị được chọn'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 8. POST /api/auth/register
   * Đăng ký tài khoản mới và gửi Email xác nhận
   */
  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ipAddress = getClientIp(req);
      const result = await AuthService.register(req.body, ipAddress);
      ApiResponseBuilder.created(
        res,
        result,
        'Đăng ký tài khoản thành công. Email xác thực đã được gửi.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 9. POST /api/auth/forgot-password
   * Yêu cầu đặt lại mật khẩu (Gửi mã OTP 6 chữ số và đường dẫn đặt lại mật khẩu qua Email)
   */
  static async forgotPassword(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { email } = req.body;
      const ipAddress = getClientIp(req);
      const result = await AuthService.forgotPassword(email, ipAddress);

      ApiResponseBuilder.success(
        res,
        result,
        'Nếu địa chỉ email tồn tại trong hệ thống, mã xác thực OTP đặt lại mật khẩu đã được gửi.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 10. POST /api/auth/verify-reset-otp
   * Xác thực mã OTP 6 chữ số để chuyển sang bước đặt mật khẩu mới
   */
  static async verifyResetOtp(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { email, otp } = req.body;
      const result = await AuthService.verifyResetOtp(email, otp);

      ApiResponseBuilder.success(
        res,
        result,
        'Xác thực mã OTP thành công. Vui lòng nhập mật khẩu mới.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 11. POST /api/auth/reset-password
   * Đặt lại mật khẩu mới sau khi xác thực Token / OTP và thu hồi toàn bộ phiên cũ
   */
  static async resetPassword(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { token, email, otp, newPassword } = req.body;
      await AuthService.resetPassword({ token, email, otp, newPassword });
      AuthController.clearAuthCookies(res);

      ApiResponseBuilder.success(
        res,
        null,
        'Đặt lại mật khẩu mới thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 12. GET hoặc POST /api/auth/verify-email
   * Xác thực địa chỉ Email qua đường dẫn (?token=...) hoặc qua mã OTP
   */
  static async verifyEmail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const token =
        (req.query?.token as string | undefined) ||
        (req.body?.token as string | undefined);
      const email =
        (req.query?.email as string | undefined) ||
        (req.body?.email as string | undefined);
      const otp = req.body?.otp as string | undefined;

      const user = await AuthService.verifyEmail({ token, email, otp });

      ApiResponseBuilder.success(
        res,
        user,
        'Xác thực địa chỉ Email thành công.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 13. POST /api/auth/resend-verification
   * Gửi lại Email xác nhận tài khoản
   */
  static async resendVerification(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { email } = req.body;
      const ipAddress = getClientIp(req);
      const result = await AuthService.resendVerificationEmail(email, ipAddress);

      ApiResponseBuilder.success(
        res,
        result,
        'Nếu tài khoản chưa xác thực, email xác nhận mới đã được gửi.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 14. POST /api/auth/change-password
   * Đổi mật khẩu khi người dùng đang đăng nhập
   */
  static async changePassword(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({
          success: false,
          message: 'Chưa đăng nhập',
        });
        return;
      }

      const { currentPassword, newPassword } = req.body;
      await AuthService.changePassword({
        userId,
        currentPassword,
        newPassword,
        currentSessionId: req.user?.sessionId,
      });

      ApiResponseBuilder.success(
        res,
        null,
        'Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất để bảo mật.'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 15. GET /api/auth/csrf-token
   * Cấp mới mã bảo mật chống tấn công CSRF (Double-Submit Cookie)
   */
  static async getCsrfToken(req: Request, res: Response): Promise<void> {
    const csrfToken = issueCsrfToken(req, res);
    ApiResponseBuilder.success(
      res,
      { csrfToken },
      'Khởi tạo mã bảo mật CSRF thành công'
    );
  }

  /**
   * 16. PUT /api/auth/profile
   * Cập nhật thông tin hồ sơ & ảnh đại diện của tài khoản đang đăng nhập
   */
  static async updateProfile(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({
          success: false,
          message: 'Chưa đăng nhập',
        });
        return;
      }

      const updatedUser = await AuthService.updateProfile(
        userId,
        req.body,
        req.file
      );

      ApiResponseBuilder.success(
        res,
        updatedUser,
        'Đã lưu cập nhật thông tin cá nhân thành công'
      );
    } catch (error) {
      next(error);
    }
  }
}
