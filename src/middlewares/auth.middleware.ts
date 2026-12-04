import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JwtUserPayload } from '../utils/jwt.js';
import { AppError } from '../utils/apiError.js';
import { User } from '../models/user.model.js';
import { RefreshToken } from '../models/refreshToken.model.js';
import { isObjectIdOrHexString } from 'mongoose';
import { ACCOUNT_STATUS, AppRole } from '../config/constants.js';

// Mở rộng giao diện Request của Express để lưu trữ thông tin người dùng đã xác thực
declare global {
  namespace Express {
    interface Request {
      user?: JwtUserPayload;
    }
  }
}

/**
 * Trích xuất Access Token từ HttpOnly Cookie hoặc tiêu đề Authorization (Bearer <token>)
 */
const extractAccessToken = (req: Request): string | null => {
  if (req.cookies && typeof req.cookies.accessToken === 'string' && req.cookies.accessToken.trim()) {
    return req.cookies.accessToken.trim();
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    return token ? token.trim() : null;
  }

  return null;
};

/**
 * Middleware xác thực người dùng qua JWT Access Token (hỗ trợ cả Cookie HttpOnly và Bearer Header)
 */
export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      return next(
        AppError.unauthorized(
          'Vui lòng đăng nhập để tiếp tục truy cập.',
          'AUTH_TOKEN_MISSING'
        )
      );
    }

    const decoded = verifyAccessToken(token);

    // Truy vấn cơ sở dữ liệu để đảm bảo tài khoản vẫn tồn tại, đang hoạt động và chưa đổi mật khẩu
    const existingUser = await User.findById(decoded.userId).select(
      '+isActive +status +lockUntil +passwordChangedAt'
    );

    if (!existingUser) {
      return next(
        AppError.unauthorized(
          'Tài khoản người dùng không còn tồn tại trong hệ thống.',
          'USER_NOT_FOUND'
        )
      );
    }

    if (existingUser.status === ACCOUNT_STATUS.BANNED) {
      return next(
        AppError.forbidden(
          'Tài khoản của bạn đã bị khóa vĩnh viễn. Vui lòng liên hệ giáo viên quản lý.',
          'ACCOUNT_BANNED'
        )
      );
    }

    if (existingUser.isCurrentlyLocked()) {
      return next(
        AppError.locked(
          'Tài khoản của bạn đang bị tạm khóa. Vui lòng thử lại sau hoặc liên hệ giáo viên.',
          undefined,
          'ACCOUNT_LOCKED'
        )
      );
    }

    if (!existingUser.isActive) {
      return next(
        AppError.forbidden(
          'Tài khoản của bạn đã bị vô hiệu hóa.',
          'ACCOUNT_INACTIVE'
        )
      );
    }

    // Kiểm tra xem mật khẩu có bị thay đổi sau thời điểm cấp Access Token này hay không
    if (decoded.iat && existingUser.changedPasswordAfter(decoded.iat)) {
      return next(
        AppError.unauthorized(
          'Mật khẩu đã được thay đổi gần đây. Vui lòng đăng nhập lại.',
          'PASSWORD_CHANGED'
        )
      );
    }

    const activeSession =
      isObjectIdOrHexString(decoded.sessionId) &&
      await RefreshToken.exists({
        _id: decoded.sessionId,
        user: existingUser._id,
        isRevoked: false,
        expiresAt: { $gt: new Date() },
      });
    if (!activeSession) {
      return next(
        AppError.unauthorized('Phiên đăng nhập đã kết thúc.', 'SESSION_INACTIVE')
      );
    }

    // Luôn gán role thực tế từ Database (chống việc giả mạo quyền từ phía Client)
    req.user = {
      userId: existingUser._id.toString(),
      username: existingUser.username,
      email: existingUser.email || '',
      studentCode: existingUser.studentCode,
      role: existingUser.role,
      sessionId: decoded.sessionId,
    };

    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return next(
        AppError.unauthorized(
          'Phiên truy cập đã hết hạn, vui lòng làm mới token hoặc đăng nhập lại.',
          'ACCESS_TOKEN_EXPIRED'
        )
      );
    }
    if (error.name === 'JsonWebTokenError') {
      return next(
        AppError.unauthorized(
          'Mã token xác thực không hợp lệ hoặc đã bị can thiệp.',
          'INVALID_ACCESS_TOKEN'
        )
      );
    }
    next(error);
  }
};

/**
 * Middleware phân quyền người dùng theo 2 vai trò: 'admin' (Giáo viên) và 'user' (Học sinh)
 */
export const authorize = (...roles: AppRole[]) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(AppError.unauthorized('Chưa xác thực người dùng.', 'UNAUTHENTICATED'));
    }

    const userRoleNormalized = String(req.user.role).toLowerCase() as AppRole;
    const allowedNormalized = roles.map((r) => String(r).toLowerCase());

    if (!allowedNormalized.includes(userRoleNormalized)) {
      return next(
        AppError.forbidden(
          'Bạn không có quyền truy cập tài nguyên này.',
          'INSUFFICIENT_PERMISSIONS'
        )
      );
    }

    next();
  };
};
