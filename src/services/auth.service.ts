import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { User, IUserDocument } from '../models/user.model.js';
import { AVATAR_UPLOADS_DIR } from '../middlewares/upload.middleware.js';
import { Student } from '../models/student.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { TuitionRecord } from '../models/tuition.model.js';
import { RefreshToken } from '../models/refreshToken.model.js';
import { VerificationToken } from '../models/verificationToken.model.js';
import { AppError } from '../utils/apiError.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  generateSecureToken,
  generateNumericOtp,
  parseDurationToMs,
  parseUserAgent,
} from '../utils/jwt.js';
import {
  APP_ROLES,
  AppRole,
  ACCOUNT_STATUS,
  VERIFICATION_TOKEN_TYPES,
} from '../config/constants.js';
import { ENV } from '../config/env.js';
import { MailService } from './mail.service.js';
import { StorageService, DirectUploadedFile } from './storage.service.js';

// Hằng số băm giả định dùng để cân bằng thời gian xử lý khi tài khoản không tồn tại (Chống Timing Attack)
const DUMMY_PASSWORD_HASH =
  '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewdBPj4oL8E9.K2G';

export interface StudentProfileSnapshot {
  id: string;
  studentCode: string;
  gender: 'Nam' | 'Nữ';
  dateOfBirth: string;
  parentPhone: string;
  address: string;
  classes: string[];
  academicYear: string;
  status: string;
  gpa: number | null;
}

export interface FormattedUserResponse {
  id: string;
  username: string;
  email: string;
  studentCode?: string | null;
  fullName: string;
  role: AppRole;
  status: string;
  isActive: boolean;
  isEmailVerified: boolean;
  avatarUrl?: string;
  phoneNumber?: string;
  title?: string;
  bio?: string;
  address?: string;
  studentInfo?: StudentProfileSnapshot | null;
  lastLoginAt?: Date | null;
  createdAt?: Date;
}

export interface AuthSessionResult {
  user: FormattedUserResponse;
  tokens: {
    accessToken: string;
    refreshToken: string;
    expiresIn: string;
    accessTokenMaxAgeMs: number;
    refreshTokenMaxAgeMs: number;
  };
  session: {
    id: string;
    deviceInfo: string;
    ipAddress: string;
    expiresAt: Date;
  };
  redirectTo: string;
}

export class AuthService {
  /**
   * Chuẩn hóa dữ liệu người dùng trả về cho Client (Tuyệt đối không trả về mật khẩu hay trường nhạy cảm)
   */
  private static formatUser(user: IUserDocument): FormattedUserResponse {
    const normalizedRole =
      String(user.role).toLowerCase() === APP_ROLES.ADMIN
        ? APP_ROLES.ADMIN
        : APP_ROLES.USER;

    return {
      id: user._id.toString(),
      username: user.username,
      email: user.email || '',
      studentCode: user.studentCode || null,
      fullName: user.fullName,
      role: normalizedRole,
      status: user.status || ACCOUNT_STATUS.ACTIVE,
      isActive: user.isActive,
      isEmailVerified: Boolean(user.isEmailVerified),
      avatarUrl: user.avatarUrl || '',
      phoneNumber: user.phoneNumber || '',
      title: user.title || 'Giáo viên phụ trách',
      bio: user.bio || '',
      address: user.address || '',
      lastLoginAt: user.lastLoginAt || null,
      createdAt: user.createdAt,
    };
  }

  /**
   * Điều hướng mặc định theo vai trò sau khi đăng nhập:
   * - admin (Giáo viên): /dashboard
   * - user (Học sinh): /dashboard (hoặc trang tổng quan học sinh)
   */
  private static getRedirectPathByRole(role: AppRole): string {
    return String(role).toLowerCase() === APP_ROLES.ADMIN ? '/dashboard' : '/dashboard';
  }

  /**
   * Tìm kiếm tài khoản theo Email, Username hoặc Mã học sinh (studentCode)
   */
  private static async findUserByIdentifier(
    rawIdentifier: string
  ): Promise<IUserDocument | null> {
    const trimmed = rawIdentifier.trim();
    const lower = trimmed.toLowerCase();
    const upper = trimmed.toUpperCase();

    const user = await User.findOne({
      $or: [
        { email: lower },
        { username: lower },
        { studentCode: upper },
      ],
    }).select('+password +failedLoginAttempts +lockUntil +status +isActive +passwordChangedAt');

    return user;
  }

  /**
   * 1. ĐĂNG NHẬP HỆ THỐNG (POST /api/auth/login)
   * - Hỗ trợ đăng nhập bằng Email, Username hoặc Mã học sinh (HSxxxx)
   * - Không tiết lộ tài khoản có tồn tại hay không qua thông báo lỗi
   * - Giới hạn số lần đăng nhập sai (Tự động khóa tạm thời khi vượt ngưỡng)
   * - Kiểm tra trạng thái tài khoản (ACTIVE, LOCKED, BANNED)
   * - Cấp cặp Access Token (JWT) và Refresh Token (Rotation + Lưu DB)
   */
  static async login(params: {
    identifier: string;
    password: string;
    rememberMe?: boolean;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<AuthSessionResult> {
    const {
      identifier,
      password,
      rememberMe = false,
      ipAddress = '',
      userAgent = '',
    } = params;

    const user = await this.findUserByIdentifier(identifier);

    // Không tiết lộ Email / Username / Mã học sinh có tồn tại hay không
    if (!user) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      throw AppError.unauthorized(
        'Thông tin đăng nhập hoặc mật khẩu không chính xác.',
        'INVALID_CREDENTIALS'
      );
    }

    // Kiểm tra tài khoản đã bị chuyển vào thùng rác (xóa mềm)
    if (user.isDeleted) {
      throw AppError.forbidden(
        'Tài khoản của bạn đã bị chuyển vào thùng rác hoặc vô hiệu hóa. Vui lòng liên hệ giáo viên quản lý.',
        'ACCOUNT_DELETED'
      );
    }

    // Kiểm tra trạng thái tài khoản: BANNED (Khóa vĩnh viễn)
    if (user.status === ACCOUNT_STATUS.BANNED) {
      throw AppError.forbidden(
        'Tài khoản của bạn đã bị khóa vĩnh viễn. Vui lòng liên hệ giáo viên quản lý.',
        'ACCOUNT_BANNED'
      );
    }

    // Kiểm tra trạng thái tài khoản: LOCKED (Đang bị tạm khóa)
    if (user.isCurrentlyLocked()) {
      const remainingMs = user.lockUntil
        ? Math.max(0, user.lockUntil.getTime() - Date.now())
        : ENV.LOCK_TIME_MINUTES * 60 * 1000;
      const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));

      throw AppError.locked(
        `Tài khoản đang bị tạm khóa do nhập sai mật khẩu nhiều lần. Vui lòng thử lại sau ${remainingMinutes} phút.`,
        {
          remainingMinutes,
          lockUntil: user.lockUntil,
        },
        'ACCOUNT_LOCKED'
      );
    }

    if (!user.isActive) {
      throw AppError.forbidden(
        'Tài khoản của bạn đang bị tạm ngưng hoạt động. Vui lòng liên hệ giáo viên.',
        'ACCOUNT_INACTIVE'
      );
    }

    // Đối chiếu mật khẩu đã băm bằng BCrypt
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      await user.incrementLoginAttempts();

      if (user.isCurrentlyLocked()) {
        throw AppError.locked(
          `Bạn đã nhập sai mật khẩu quá ${ENV.MAX_LOGIN_ATTEMPTS} lần. Tài khoản bị tạm khóa trong ${ENV.LOCK_TIME_MINUTES} phút.`,
          {
            remainingMinutes: ENV.LOCK_TIME_MINUTES,
            lockUntil: user.lockUntil,
          },
          'ACCOUNT_LOCKED'
        );
      }

      // Thông báo lỗi chung để không tiết lộ tài khoản tồn tại
      throw AppError.unauthorized(
        'Thông tin đăng nhập hoặc mật khẩu không chính xác.',
        'INVALID_CREDENTIALS'
      );
    }

    // Kiểm tra chính sách xác thực Email nếu hệ thống bật bắt buộc
    if (ENV.REQUIRE_EMAIL_VERIFICATION && !user.isEmailVerified) {
      throw AppError.forbidden(
        'Tài khoản của bạn chưa được xác thực Email. Vui lòng kiểm tra hộp thư để hoàn tất xác thực.',
        'EMAIL_NOT_VERIFIED'
      );
    }

    // Đăng nhập thành công: Đặt lại số lần thử sai và cập nhật thời điểm đăng nhập cuối
    await user.resetLoginAttempts(ipAddress);

    // Khởi tạo phiên đăng nhập mới và lưu Refresh Token vào DB
    const familyId = generateSecureToken(16);
    const tokenId = generateSecureToken(16);
    const normalizedRole =
      String(user.role).toLowerCase() === APP_ROLES.ADMIN
        ? APP_ROLES.ADMIN
        : APP_ROLES.USER;

    const refreshTokenData = signRefreshToken(
      {
        userId: user._id.toString(),
        familyId,
        tokenId,
        rememberMe,
      },
      rememberMe
    );

    const deviceInfo = parseUserAgent(userAgent);
    const sessionDoc = await RefreshToken.create({
      user: user._id,
      tokenHash: hashToken(refreshTokenData.token),
      familyId,
      deviceInfo,
      userAgent,
      ipAddress,
      rememberMe,
      expiresAt: refreshTokenData.expiresAt,
      lastUsedAt: new Date(),
      isRevoked: false,
    });

    const accessToken = signAccessToken({
      userId: user._id.toString(),
      username: user.username,
      email: user.email || '',
      studentCode: user.studentCode,
      role: normalizedRole,
      sessionId: sessionDoc._id.toString(),
    });

    const accessTokenMaxAgeMs = parseDurationToMs(ENV.JWT_EXPIRES_IN);

    return {
      user: this.formatUser(user),
      tokens: {
        accessToken,
        refreshToken: refreshTokenData.token,
        expiresIn: ENV.JWT_EXPIRES_IN,
        accessTokenMaxAgeMs,
        refreshTokenMaxAgeMs: refreshTokenData.maxAgeMs,
      },
      session: {
        id: sessionDoc._id.toString(),
        deviceInfo,
        ipAddress,
        expiresAt: refreshTokenData.expiresAt,
      },
      redirectTo: this.getRedirectPathByRole(normalizedRole),
    };
  }

  /**
   * 2. LÀM MỚI ACCESS TOKEN (POST /api/auth/refresh-token)
   * - Áp dụng cơ chế Refresh Token Rotation (Mỗi lần làm mới sẽ thu hồi Refresh Token cũ và cấp cặp mới)
   * - Phát hiện tái sử dụng Refresh Token (Token Theft Detection): Nếu một Refresh Token đã thu hồi bị dùng lại,
   *   hệ thống tự động vô hiệu hóa toàn bộ nhánh phiên đăng nhập (familyId) đó để bảo vệ người dùng
   */
  static async refreshAccessToken(params: {
    rawRefreshToken: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<AuthSessionResult> {
    const { rawRefreshToken, ipAddress = '', userAgent = '' } = params;

    if (!rawRefreshToken) {
      throw AppError.unauthorized(
        'Không tìm thấy Refresh Token. Vui lòng đăng nhập lại.',
        'REFRESH_TOKEN_MISSING'
      );
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(rawRefreshToken);
    } catch {
      throw AppError.unauthorized(
        'Phiên đăng nhập đã hết hạn hoặc Refresh Token không hợp lệ.',
        'INVALID_REFRESH_TOKEN'
      );
    }

    const incomingTokenHash = hashToken(rawRefreshToken);
    const storedSession = await RefreshToken.findOne({ tokenHash: incomingTokenHash });

    if (!storedSession) {
      // Nếu token hợp lệ chữ ký nhưng không tồn tại trong DB, thu hồi toàn bộ familyId để phòng ngừa rò rỉ
      if (decoded.familyId) {
        await RefreshToken.updateMany(
          { familyId: decoded.familyId, isRevoked: false },
          {
            isRevoked: true,
            revokedAt: new Date(),
            revokedReason: 'REUSE_DETECTED',
          }
        );
      }
      throw AppError.unauthorized(
        'Phiên đăng nhập không tồn tại hoặc đã bị thu hồi.',
        'SESSION_NOT_FOUND'
      );
    }

    // Phát hiện Token đã bị thu hồi nhưng vẫn được gửi lên (nghi vấn đánh cắp Refresh Token)
    if (storedSession.isRevoked) {
      await RefreshToken.updateMany(
        { familyId: storedSession.familyId, isRevoked: false },
        {
          isRevoked: true,
          revokedAt: new Date(),
          revokedReason: 'REUSE_DETECTED',
        }
      );
      throw AppError.unauthorized(
        'Phát hiện phiên đăng nhập bất thường. Vì lý do bảo mật, vui lòng đăng nhập lại.',
        'REFRESH_TOKEN_REUSED'
      );
    }

    if (storedSession.isExpired()) {
      storedSession.isRevoked = true;
      storedSession.revokedAt = new Date();
      storedSession.revokedReason = 'EXPIRED';
      await storedSession.save();

      throw AppError.unauthorized(
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        'REFRESH_TOKEN_EXPIRED'
      );
    }

    const user = await User.findById(storedSession.user).select(
      '+isActive +status +lockUntil +passwordChangedAt'
    );

    if (!user || !user.isActive || user.status !== ACCOUNT_STATUS.ACTIVE || user.isCurrentlyLocked()) {
      storedSession.isRevoked = true;
      storedSession.revokedAt = new Date();
      storedSession.revokedReason = 'ACCOUNT_DISABLED';
      await storedSession.save();

      throw AppError.unauthorized(
        'Tài khoản người dùng hiện không khả dụng.',
        'ACCOUNT_UNAVAILABLE'
      );
    }

    // Xoay vòng Refresh Token (Refresh Token Rotation)
    const newTokenId = generateSecureToken(16);
    const newRefreshData = signRefreshToken(
      {
        userId: user._id.toString(),
        familyId: storedSession.familyId,
        tokenId: newTokenId,
        rememberMe: storedSession.rememberMe,
      },
      storedSession.rememberMe
    );

    const newTokenHash = hashToken(newRefreshData.token);

    const deviceInfo = userAgent ? parseUserAgent(userAgent) : storedSession.deviceInfo;
    // Giữ nguyên sessionId và không cho refresh khôi phục phiên vừa bị thu hồi.
    const newSessionDoc = await RefreshToken.findOneAndUpdate(
      {
        _id: storedSession._id,
        tokenHash: incomingTokenHash,
        isRevoked: false,
        expiresAt: { $gt: new Date() },
      },
      {
        tokenHash: newTokenHash,
        deviceInfo,
        userAgent: userAgent || storedSession.userAgent,
        ipAddress: ipAddress || storedSession.ipAddress,
        expiresAt: newRefreshData.expiresAt,
        lastUsedAt: new Date(),
      },
      { new: true }
    );
    if (!newSessionDoc) {
      throw AppError.unauthorized('Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.', 'SESSION_INACTIVE');
    }

    const normalizedRole =
      String(user.role).toLowerCase() === APP_ROLES.ADMIN
        ? APP_ROLES.ADMIN
        : APP_ROLES.USER;

    const newAccessToken = signAccessToken({
      userId: user._id.toString(),
      username: user.username,
      email: user.email || '',
      studentCode: user.studentCode,
      role: normalizedRole,
      sessionId: newSessionDoc._id.toString(),
    });

    return {
      user: this.formatUser(user),
      tokens: {
        accessToken: newAccessToken,
        refreshToken: newRefreshData.token,
        expiresIn: ENV.JWT_EXPIRES_IN,
        accessTokenMaxAgeMs: parseDurationToMs(ENV.JWT_EXPIRES_IN),
        refreshTokenMaxAgeMs: newRefreshData.maxAgeMs,
      },
      session: {
        id: newSessionDoc._id.toString(),
        deviceInfo,
        ipAddress: newSessionDoc.ipAddress,
        expiresAt: newRefreshData.expiresAt,
      },
      redirectTo: this.getRedirectPathByRole(normalizedRole),
    };
  }

  /**
   * 3. ĐĂNG XUẤT VÀ THU HỒI REFRESH TOKEN (POST /api/auth/logout)
   */
  static async logout(rawRefreshToken?: string, sessionId?: string): Promise<void> {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      await RefreshToken.findOneAndUpdate(
        { tokenHash, isRevoked: false },
        {
          isRevoked: true,
          revokedAt: new Date(),
          revokedReason: 'LOGOUT',
        }
      );
    } else if (sessionId) {
      await RefreshToken.findByIdAndUpdate(sessionId, {
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: 'LOGOUT',
      });
    }
  }

  /**
   * 4. ĐĂNG XUẤT KHỎI TẤT CẢ THIẾT BỊ (POST /api/auth/logout-all)
   */
  static async logoutAllDevices(userId: string): Promise<{ revokedCount: number }> {
    const result = await RefreshToken.updateMany(
      { user: userId, isRevoked: false },
      {
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: 'LOGOUT_ALL_DEVICES',
      }
    );
    return { revokedCount: result.modifiedCount };
  }

  /**
   * 5. QUẢN LÝ ĐA THIẾT BỊ: LẤY DANH SÁCH PHIÊN ĐĂNG NHẬP ĐANG HOẠT ĐỘNG (GET /api/auth/sessions)
   */
  static async getActiveSessions(userId: string, currentSessionId?: string) {
    const sessions = await RefreshToken.find({
      user: userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    }).sort({ lastUsedAt: -1 });

    return sessions.map((s) => ({
      id: s._id.toString(),
      deviceInfo: s.deviceInfo,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      lastUsedAt: s.lastUsedAt,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrentSession: currentSessionId ? s._id.toString() === currentSessionId : false,
    }));
  }

  /**
   * 6. THU HỒI MỘT PHIÊN ĐĂNG NHẬP TRÊN THIẾT BỊ CỤ THỂ (DELETE /api/auth/sessions/:sessionId)
   */
  static async revokeDeviceSession(userId: string, sessionId: string): Promise<void> {
    const session = await RefreshToken.findOne({ _id: sessionId, user: userId });
    if (!session) {
      throw AppError.notFound('Không tìm thấy phiên đăng nhập này.');
    }

    session.isRevoked = true;
    session.revokedAt = new Date();
    session.revokedReason = 'SESSION_TERMINATED';
    await session.save();
  }

  /**
   * Tìm hồ sơ Student liên kết với tài khoản User (nếu là vai trò Học sinh)
   */
  private static async findLinkedStudentForUser(user: IUserDocument) {
    const orConds: Record<string, unknown>[] = [];
    if (user.studentProfile) {
      orConds.push({ _id: user.studentProfile });
    }
    if (user.studentCode) {
      orConds.push({ studentCode: user.studentCode.toUpperCase() });
    }
    if (user.email) {
      orConds.push({ email: user.email.toLowerCase() });
    }
    if (orConds.length === 0) return null;

    return Student.findOne({
      isDeleted: false,
      $or: orConds,
    });
  }

  private static toStudentSnapshot(stu: any): StudentProfileSnapshot | null {
    if (!stu) return null;
    const rawClasses =
      Array.isArray(stu.classes) && stu.classes.length > 0
        ? stu.classes
        : stu.className
        ? [stu.className]
        : [];
    const cleanClasses = rawClasses.filter(
      (c: string) => c && c.trim() && c.trim() !== 'Chưa xếp lớp'
    );
    return {
      id: stu._id.toString(),
      studentCode: stu.studentCode || '',
      gender: stu.gender === 'Nam' ? 'Nam' : 'Nữ',
      dateOfBirth: stu.dateOfBirth || '',
      parentPhone: stu.parentPhone || '',
      address: stu.address || '',
      classes: cleanClasses,
      academicYear: stu.academicYear || '2025-2026',
      status: stu.status || 'Đang học',
      gpa: typeof stu.gpa === 'number' ? stu.gpa : null,
    };
  }

  /**
   * 7. LẤY THÔNG TIN NGƯỜNG DÙNG ĐANG ĐĂNG NHẬP (GET /api/auth/me)
   */
  static async getCurrentUser(userId: string): Promise<FormattedUserResponse> {
    const user = await User.findById(userId);
    if (!user) {
      throw AppError.notFound('Không tìm thấy thông tin tài khoản người dùng.');
    }

    const formatted = this.formatUser(user);
    if (String(user.role).toLowerCase() !== APP_ROLES.ADMIN) {
      const linkedStudent = await this.findLinkedStudentForUser(user);
      if (linkedStudent) {
        formatted.studentCode = linkedStudent.studentCode || formatted.studentCode;
        formatted.address = formatted.address || linkedStudent.address || '';
        formatted.studentInfo = this.toStudentSnapshot(linkedStudent);
      }
    }
    return formatted;
  }

  /**
   * 8. ĐĂNG KÝ TÀI KHOẢN MỚI VÀ GỬI EMAIL XÁC NHẬN (POST /api/auth/register)
   */
  static async register(
    data: {
      username: string;
      email: string;
      studentCode?: string;
      password?: string;
      fullName: string;
      role?: AppRole;
      phoneNumber?: string;
    },
    ipAddress = ''
  ): Promise<{
    user: FormattedUserResponse;
    verificationSent: boolean;
    devVerification?: { otp: string; token: string };
  }> {
    const cleanUsername = data.username.trim().toLowerCase();
    const cleanEmail = data.email.trim().toLowerCase();
    const cleanStudentCode = data.studentCode
      ? data.studentCode.trim().toUpperCase()
      : undefined;

    const existingUsername = await User.findOne({ username: cleanUsername });
    if (existingUsername) {
      throw AppError.conflict('Tên đăng nhập đã được sử dụng.');
    }

    const existingEmail = await User.findOne({ email: cleanEmail });
    if (existingEmail) {
      throw AppError.conflict('Địa chỉ email đã được sử dụng.');
    }

    if (cleanStudentCode) {
      const existingCode = await User.findOne({ studentCode: cleanStudentCode });
      if (existingCode) {
        throw AppError.conflict(`Mã học sinh "${cleanStudentCode}" đã được liên kết với một tài khoản khác.`);
      }
    }

    // Nếu là tài khoản học sinh (role 'user') và có mã học sinh, liên kết với hồ sơ Student nếu có
    let studentProfileId = null;
    const role: AppRole =
      data.role === APP_ROLES.ADMIN ? APP_ROLES.ADMIN : APP_ROLES.USER;

    if (role === APP_ROLES.USER && cleanStudentCode) {
      const studentDoc = await Student.findOne({ studentCode: cleanStudentCode });
      if (studentDoc) {
        studentProfileId = studentDoc._id;
      }
    }

    const newUser = await User.create({
      username: cleanUsername,
      email: cleanEmail,
      studentCode: cleanStudentCode,
      studentProfile: studentProfileId,
      password: data.password,
      fullName: data.fullName.trim(),
      role,
      status: ACCOUNT_STATUS.ACTIVE,
      isActive: true,
      isEmailVerified: false,
      phoneNumber: data.phoneNumber || '',
    });

    // Tạo Verification Token và gửi Email xác nhận
    const rawToken = generateSecureToken(32);
    const otp = generateNumericOtp();
    const expiresAt = new Date(
      Date.now() + ENV.EMAIL_VERIFICATION_EXPIRES_HOURS * 60 * 60 * 1000
    );

    await VerificationToken.create({
      user: newUser._id,
      email: newUser.email,
      type: VERIFICATION_TOKEN_TYPES.EMAIL_VERIFICATION,
      tokenHash: hashToken(rawToken),
      otpHash: hashToken(otp),
      expiresAt,
      ipAddress,
    });

    const verificationSent = await MailService.sendEmailVerification({
      to: newUser.email || '',
      fullName: newUser.fullName,
      otp,
      verificationToken: rawToken,
      expiresHours: ENV.EMAIL_VERIFICATION_EXPIRES_HOURS,
    });

    return {
      user: this.formatUser(newUser),
      verificationSent,
      ...(!ENV.IS_PROD && { devVerification: { otp, token: rawToken } }),
    };
  }

  /**
   * 9. QUÊN MẬT KHẨU - YÊU CẦU ĐẶT LẠI MẬT KHẨU (POST /api/auth/forgot-password)
   * - Không tiết lộ email có tồn tại trong hệ thống hay không
   * - Tạo mã OTP 6 chữ số và Reset Token có thời hạn (mặc định 10 phút)
   */
  static async forgotPassword(
    email: string,
    ipAddress = ''
  ): Promise<{
    sent: boolean;
    expiresInMinutes: number;
  }> {
    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });

    // Nếu không tìm thấy email, vẫn trả về phản hồi thành công giả lập để chống dò quét Email
    if (!user || user.status === ACCOUNT_STATUS.BANNED) {
      return {
        sent: true,
        expiresInMinutes: ENV.OTP_EXPIRES_MINUTES,
      };
    }

    if (!user.email) {
      throw AppError.badRequest(
        'Tài khoản này chưa thiết lập địa chỉ email. Vui lòng liên hệ giáo viên để được hỗ trợ đặt lại mật khẩu.'
      );
    }

    // Vô hiệu hóa các mã đặt lại mật khẩu cũ chưa sử dụng của người dùng này
    await VerificationToken.updateMany(
      {
        user: user._id,
        type: VERIFICATION_TOKEN_TYPES.PASSWORD_RESET,
        isUsed: false,
      },
      {
        isUsed: true,
        usedAt: new Date(),
      }
    );

    const rawResetToken = generateSecureToken(32);
    const otp = generateNumericOtp();
    const expiresAt = new Date(Date.now() + ENV.OTP_EXPIRES_MINUTES * 60 * 1000);

    await VerificationToken.create({
      user: user._id,
      email: user.email,
      type: VERIFICATION_TOKEN_TYPES.PASSWORD_RESET,
      tokenHash: hashToken(rawResetToken),
      otpHash: hashToken(otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt,
      isUsed: false,
      ipAddress,
    });

    await MailService.sendPasswordResetEmail({
      to: user.email,
      fullName: user.fullName,
      otp,
      resetToken: rawResetToken,
      expiresMinutes: ENV.OTP_EXPIRES_MINUTES,
    });

    return {
      sent: true,
      expiresInMinutes: ENV.OTP_EXPIRES_MINUTES,
    };
  }

  /**
   * 10. XÁC THỰC MÃ OTP ĐẶT LẠI MẬT KHẨU (POST /api/auth/verify-reset-otp)
   * - Kiểm tra thời hạn của OTP và giới hạn số lần nhập sai OTP (tối đa 5 lần)
   * - Cấp mã resetToken phiên ngắn hạn để chuyển sang bước nhập mật khẩu mới
   */
  static async verifyResetOtp(
    email: string,
    otp: string
  ): Promise<{ verified: boolean; resetToken: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const record = await VerificationToken.findOne({
      email: cleanEmail,
      type: VERIFICATION_TOKEN_TYPES.PASSWORD_RESET,
      isUsed: false,
    }).sort({ createdAt: -1 });

    if (!record || record.isExpired()) {
      throw AppError.badRequest(
        'Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.',
        undefined,
        'OTP_INVALID_OR_EXPIRED'
      );
    }

    if (record.attempts >= record.maxAttempts) {
      record.isUsed = true;
      await record.save();
      throw AppError.tooManyRequests(
        'Bạn đã nhập sai mã OTP quá số lần quy định. Vui lòng yêu cầu mã OTP mới.',
        undefined,
        'OTP_MAX_ATTEMPTS_EXCEEDED'
      );
    }

    const incomingOtpHash = hashToken(otp.trim());
    if (incomingOtpHash !== record.otpHash) {
      record.attempts += 1;
      if (record.attempts >= record.maxAttempts) {
        record.isUsed = true;
      }
      await record.save();

      const remaining = Math.max(0, record.maxAttempts - record.attempts);
      throw AppError.badRequest(
        `Mã xác thực OTP không chính xác. Bạn còn ${remaining} lần thử.`,
        { remainingAttempts: remaining },
        'OTP_MISMATCH'
      );
    }

    // Khi OTP hợp lệ: Cấp một resetToken mới và gia hạn thêm 10 phút để người dùng nhập mật khẩu mới
    const sessionResetToken = generateSecureToken(32);
    record.tokenHash = hashToken(sessionResetToken);
    record.expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await record.save();

    return {
      verified: true,
      resetToken: sessionResetToken,
    };
  }

  /**
   * 11. ĐẶT LẠI MẬT KHẨU MỚI (POST /api/auth/reset-password)
   * - Chấp nhận xác thực qua Reset Token hoặc qua cặp (Email + OTP)
   * - Băm mật khẩu mới bằng BCrypt
   * - Vô hiệu hóa ngay lập tức Reset Token / OTP sau khi đặt lại mật khẩu thành công
   * - Thu hồi toàn bộ Refresh Token của tài khoản trên mọi thiết bị
   */
  static async resetPassword(params: {
    token?: string;
    email?: string;
    otp?: string;
    newPassword: string;
  }): Promise<void> {
    const { token, email, otp, newPassword } = params;

    let record = null;

    if (token && token.trim()) {
      record = await VerificationToken.findOne({
        tokenHash: hashToken(token.trim()),
        type: VERIFICATION_TOKEN_TYPES.PASSWORD_RESET,
        isUsed: false,
      });
    } else if (email && otp) {
      record = await VerificationToken.findOne({
        email: email.trim().toLowerCase(),
        type: VERIFICATION_TOKEN_TYPES.PASSWORD_RESET,
        isUsed: false,
      }).sort({ createdAt: -1 });

      if (record && !record.isExpired()) {
        if (record.attempts >= record.maxAttempts) {
          record.isUsed = true;
          await record.save();
          throw AppError.tooManyRequests(
            'Mã OTP đã bị vô hiệu hóa do nhập sai quá nhiều lần.',
            undefined,
            'OTP_MAX_ATTEMPTS_EXCEEDED'
          );
        }

        if (hashToken(otp.trim()) !== record.otpHash) {
          record.attempts += 1;
          if (record.attempts >= record.maxAttempts) {
            record.isUsed = true;
          }
          await record.save();
          throw AppError.badRequest(
            'Mã xác thực OTP không chính xác.',
            undefined,
            'OTP_MISMATCH'
          );
        }
      }
    }

    if (!record || !record.isValid()) {
      throw AppError.badRequest(
        'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng thực hiện lại.',
        undefined,
        'RESET_TOKEN_INVALID'
      );
    }

    const user = await User.findById(record.user).select(
      '+password +failedLoginAttempts +lockUntil +status +isActive'
    );
    if (!user) {
      throw AppError.notFound('Không tìm thấy người dùng.');
    }

    // Cập nhật mật khẩu mới và mở khóa tài khoản nếu đang bị khóa tạm thời do quên mật khẩu
    user.password = newPassword;
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    if (user.status === ACCOUNT_STATUS.LOCKED) {
      user.status = ACCOUNT_STATUS.ACTIVE;
      user.isActive = true;
    }
    await user.save();

    // Vô hiệu hóa Token đặt lại mật khẩu ngay lập tức
    record.isUsed = true;
    record.usedAt = new Date();
    await record.save();

    // Thu hồi toàn bộ Refresh Token đang hoạt động trên các thiết bị khác
    await RefreshToken.updateMany(
      { user: user._id, isRevoked: false },
      {
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: 'PASSWORD_RESET',
      }
    );
  }

  /**
   * 12. XÁC THỰC EMAIL TÀI KHOẢN (GET / POST /api/auth/verify-email)
   */
  static async verifyEmail(params: {
    token?: string;
    email?: string;
    otp?: string;
  }): Promise<FormattedUserResponse> {
    const { token, email, otp } = params;
    let record = null;

    if (token && token.trim()) {
      record = await VerificationToken.findOne({
        tokenHash: hashToken(token.trim()),
        type: VERIFICATION_TOKEN_TYPES.EMAIL_VERIFICATION,
        isUsed: false,
      });
    } else if (email && otp) {
      record = await VerificationToken.findOne({
        email: email.trim().toLowerCase(),
        type: VERIFICATION_TOKEN_TYPES.EMAIL_VERIFICATION,
        isUsed: false,
      }).sort({ createdAt: -1 });

      if (record && !record.isExpired()) {
        if (hashToken(otp.trim()) !== record.otpHash) {
          record.attempts += 1;
          if (record.attempts >= record.maxAttempts) {
            record.isUsed = true;
          }
          await record.save();
          throw AppError.badRequest(
            'Mã OTP xác thực Email không chính xác.',
            undefined,
            'INVALID_VERIFICATION_OTP'
          );
        }
      }
    }

    if (!record || !record.isValid()) {
      throw AppError.badRequest(
        'Đường dẫn hoặc mã xác thực Email không hợp lệ hoặc đã hết hạn.',
        undefined,
        'VERIFICATION_TOKEN_INVALID'
      );
    }

    const user = await User.findById(record.user);
    if (!user) {
      throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
    }

    user.isEmailVerified = true;
    user.emailVerifiedAt = new Date();
    await user.save({ validateBeforeSave: false });

    record.isUsed = true;
    record.usedAt = new Date();
    await record.save();

    return this.formatUser(user);
  }

  /**
   * 13. GỬI LẠI EMAIL XÁC NHẬN (POST /api/auth/resend-verification)
   */
  static async resendVerificationEmail(
    email: string,
    ipAddress = ''
  ): Promise<{
    sent: boolean;
    devVerification?: { otp: string; token: string };
  }> {
    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });

    if (!user) {
      return { sent: true };
    }

    if (!user.email) {
      throw AppError.badRequest('Tài khoản này chưa có địa chỉ email để gửi xác thực.');
    }

    if (user.isEmailVerified) {
      throw AppError.badRequest('Tài khoản này đã được xác thực Email trước đó.');
    }

    // Kiểm tra thời gian chờ tối thiểu 60 giây giữa 2 lần gửi lại
    const recentToken = await VerificationToken.findOne({
      user: user._id,
      type: VERIFICATION_TOKEN_TYPES.EMAIL_VERIFICATION,
      isUsed: false,
    }).sort({ createdAt: -1 });

    if (recentToken && Date.now() - recentToken.createdAt.getTime() < 60 * 1000) {
      const waitSeconds = Math.ceil(
        (60 * 1000 - (Date.now() - recentToken.createdAt.getTime())) / 1000
      );
      throw AppError.tooManyRequests(
        `Vui lòng đợi ${waitSeconds} giây trước khi yêu cầu gửi lại email xác thực.`
      );
    }

    // Vô hiệu hóa các token xác thực email cũ
    await VerificationToken.updateMany(
      {
        user: user._id,
        type: VERIFICATION_TOKEN_TYPES.EMAIL_VERIFICATION,
        isUsed: false,
      },
      { isUsed: true, usedAt: new Date() }
    );

    const rawToken = generateSecureToken(32);
    const otp = generateNumericOtp();
    const expiresAt = new Date(
      Date.now() + ENV.EMAIL_VERIFICATION_EXPIRES_HOURS * 60 * 60 * 1000
    );

    await VerificationToken.create({
      user: user._id,
      email: user.email,
      type: VERIFICATION_TOKEN_TYPES.EMAIL_VERIFICATION,
      tokenHash: hashToken(rawToken),
      otpHash: hashToken(otp),
      expiresAt,
      ipAddress,
    });

    await MailService.sendEmailVerification({
      to: user.email,
      fullName: user.fullName,
      otp,
      verificationToken: rawToken,
      expiresHours: ENV.EMAIL_VERIFICATION_EXPIRES_HOURS,
    });

    return {
      sent: true,
      ...(!ENV.IS_PROD && { devVerification: { otp, token: rawToken } }),
    };
  }

  /**
   * 14. ĐỔI MẬT KHẨU KHI ĐANG ĐĂNG NHẬP (POST /api/auth/change-password)
   */
  static async changePassword(params: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    currentSessionId?: string;
  }): Promise<void> {
    const { userId, currentPassword, newPassword, currentSessionId } = params;

    const user = await User.findById(userId).select('+password');
    if (!user) {
      throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      throw AppError.unauthorized(
        'Mật khẩu hiện tại không chính xác.',
        'INVALID_CURRENT_PASSWORD'
      );
    }

    user.password = newPassword;
    await user.save();

    // Thu hồi tất cả các phiên đăng nhập trên các thiết bị khác (ngoại trừ thiết bị hiện tại)
    const filter: Record<string, any> = {
      user: user._id,
      isRevoked: false,
    };
    if (currentSessionId) {
      filter._id = { $ne: currentSessionId };
    }

    await RefreshToken.updateMany(filter, {
      isRevoked: true,
      revokedAt: new Date(),
      revokedReason: 'PASSWORD_CHANGED',
    });
  }

  /**
   * 15. CẬP NHẬT THÔNG TIN HỒ SƠ & ẢNH ĐẠI DIỆN (PUT /api/auth/profile)
   */
  static async updateProfile(
    userId: string,
    payload: {
      fullName?: string;
      username?: string;
      email?: string;
      phoneNumber?: string;
      parentPhone?: string;
      gender?: 'Nam' | 'Nữ' | string;
      dateOfBirth?: string;
      title?: string;
      bio?: string;
      address?: string;
      removeAvatar?: string | boolean;
      avatarCloud?: unknown;
    },
    avatarFile?: Express.Multer.File
  ): Promise<FormattedUserResponse> {
    let directAvatars: DirectUploadedFile[] = [];
    const cleanupUploadedAvatar = async () => {
      if (avatarFile?.path && fs.existsSync(avatarFile.path)) {
        await fs.promises.unlink(avatarFile.path).catch(() => {});
      }
    };

    try {
      const user = await User.findById(userId);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      if (payload.fullName !== undefined) {
        const cleanName = String(payload.fullName).trim();
        if (cleanName.length < 2) {
          throw AppError.badRequest('Họ và tên phải có ít nhất 2 ký tự.');
        }
        user.fullName = cleanName;
      }

      if (payload.username !== undefined) {
        const cleanUsername = String(payload.username).trim().toLowerCase();
        if (cleanUsername.length < 3 || cleanUsername.length > 50) {
          throw AppError.badRequest('Tên đăng nhập phải từ 3 đến 50 ký tự.');
        }
        if (!/^[a-z0-9._-]+$/.test(cleanUsername)) {
          throw AppError.badRequest(
            'Tên đăng nhập chỉ được chứa chữ thường, chữ số và dấu chấm, gạch ngang, gạch dưới.'
          );
        }
        if (cleanUsername !== user.username) {
          const existingUsername = await User.findOne({
            username: cleanUsername,
            _id: { $ne: user._id },
          }).lean();
          if (existingUsername) {
            throw AppError.conflict(`Tên đăng nhập "${cleanUsername}" đã được sử dụng.`);
          }
          user.username = cleanUsername;
        }
      }

      if (payload.email !== undefined) {
        const cleanEmail = String(payload.email).trim().toLowerCase();
        if (cleanEmail) {
          if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
            throw AppError.badRequest('Địa chỉ Email không đúng định dạng.');
          }
          if (cleanEmail !== (user.email || '')) {
            const existingEmail = await User.findOne({
              email: cleanEmail,
              _id: { $ne: user._id },
            }).lean();
            if (existingEmail) {
              throw AppError.conflict(`Địa chỉ Email "${cleanEmail}" đã được sử dụng.`);
            }
            user.email = cleanEmail;
          }
        } else {
          user.email = undefined;
        }
      }

      if (payload.phoneNumber !== undefined) {
        const cleanPhone = String(payload.phoneNumber).trim();
        if (cleanPhone && !/^[0-9+\s.-]{8,15}$/.test(cleanPhone)) {
          throw AppError.badRequest('Số điện thoại cá nhân không hợp lệ.');
        }
        user.phoneNumber = cleanPhone;
      }

      if (payload.parentPhone !== undefined) {
        const cleanParentPhone = String(payload.parentPhone).trim();
        if (cleanParentPhone && !/^[0-9+\s.-]{8,15}$/.test(cleanParentPhone)) {
          throw AppError.badRequest('Số điện thoại phụ huynh không hợp lệ.');
        }
      }

      if (payload.title !== undefined) {
        user.title = String(payload.title).trim().slice(0, 100);
      }

      if (payload.bio !== undefined) {
        user.bio = String(payload.bio).trim().slice(0, 400);
      }

      if (payload.address !== undefined) {
        user.address = String(payload.address).trim().slice(0, 200);
      }

      const isAdminAccount = String(user.role).toLowerCase() === APP_ROLES.ADMIN;
      const oldAvatarUrl = user.avatarUrl || '';
      const shouldRemoveOldAvatar =
        isAdminAccount &&
        (payload.removeAvatar === true || payload.removeAvatar === 'true');

      // Chỉ vai trò Admin (Giáo viên) mới được tải lên / thay đổi ảnh đại diện (hỗ trợ Hybrid Cloudinary + Local Disk)
      if (isAdminAccount) {
        directAvatars = StorageService.parseDirectUploads(payload.avatarCloud, 'avatars', {
          imagesOnly: true,
        });
      }

      if (!isAdminAccount && avatarFile) {
        await cleanupUploadedAvatar();
      } else if (isAdminAccount && directAvatars.length > 0) {
        user.avatarUrl = directAvatars[0].url;
      } else if (isAdminAccount && avatarFile) {
        const storedAvatar = await StorageService.persistMulterFile(
          avatarFile,
          'avatars',
          avatarFile.originalname
        );
        user.avatarUrl = storedAvatar.url;
      } else if (shouldRemoveOldAvatar) {
        user.avatarUrl = '';
      }

      await user.save();

      // Dọn dẹp tệp ảnh đại diện cũ (trên Cloudinary hoặc ổ đĩa Local) nếu đã thay ảnh mới hoặc gỡ bỏ
      if (oldAvatarUrl && oldAvatarUrl !== user.avatarUrl) {
        await StorageService.deleteStoredFile(
          oldAvatarUrl,
          AVATAR_UPLOADS_DIR
        );
      }

      // Nếu là tài khoản học sinh: đồng bộ 2 chiều sang hồ sơ Student (chỉ các trường cá nhân cho phép, khóa chặt lớp/GPA/mã HS)
      let studentSnapshot: StudentProfileSnapshot | null = null;
      if (String(user.role).toLowerCase() !== APP_ROLES.ADMIN) {
        let linkedStudent = await this.findLinkedStudentForUser(user);

        // Nếu tài khoản học sinh được tạo từ trang Tài khoản mà chưa có bản ghi Student tương ứng thì khởi tạo liên kết tự động
        if (!linkedStudent) {
          let codeToUse = (user.studentCode || '').trim().toUpperCase();
          if (!codeToUse) {
            const yearPrefix = `HS${new Date().getFullYear()}`;
            const count = await Student.countDocuments();
            codeToUse = `${yearPrefix}${String(count + 1).padStart(4, '0')}`;
            const exists = await Student.findOne({ studentCode: codeToUse }).lean();
            if (exists) {
              codeToUse = `${yearPrefix}${Math.floor(1000 + Math.random() * 9000)}`;
            }
          }
          linkedStudent = await Student.create({
            studentCode: codeToUse,
            fullName: user.fullName,
            email: user.email || '',
            gender: payload.gender === 'Nam' ? 'Nam' : 'Nữ',
            classes: ['Chưa xếp lớp'],
            className: 'Chưa xếp lớp',
            parentPhone: payload.parentPhone ? String(payload.parentPhone).trim() : '',
            dateOfBirth: payload.dateOfBirth ? String(payload.dateOfBirth).trim() : '',
            address: user.address || '',
          });
        } else {
          linkedStudent.fullName = user.fullName;
          linkedStudent.email = user.email || '';
          if (payload.gender === 'Nam' || payload.gender === 'Nữ') {
            linkedStudent.gender = payload.gender;
          }
          if (payload.dateOfBirth !== undefined) {
            linkedStudent.dateOfBirth = String(payload.dateOfBirth).trim().slice(0, 20);
          }
          if (payload.parentPhone !== undefined) {
            linkedStudent.parentPhone = String(payload.parentPhone).trim();
          }
          if (payload.address !== undefined) {
            linkedStudent.address = user.address || '';
          }
          await linkedStudent.save();

          // Đồng bộ họ tên mới sang Đơn xin nghỉ & Phiếu học phí để Giáo viên nhìn thống nhất
          await Promise.all([
            LeaveRequest.updateMany(
              { studentId: linkedStudent._id },
              { $set: { studentName: linkedStudent.fullName } }
            ),
            TuitionRecord.updateMany(
              { studentId: linkedStudent._id },
              { $set: { studentName: linkedStudent.fullName } }
            ),
          ]).catch(() => {});
        }

        if (
          !user.studentProfile ||
          user.studentProfile.toString() !== linkedStudent._id.toString() ||
          user.studentCode !== linkedStudent.studentCode
        ) {
          user.studentProfile = linkedStudent._id as any;
          user.studentCode = linkedStudent.studentCode;
          await user.save({ validateBeforeSave: false });
        }

        studentSnapshot = this.toStudentSnapshot(linkedStudent);
      }

      const formatted = this.formatUser(user);
      if (studentSnapshot) {
        formatted.studentInfo = studentSnapshot;
      }
      return formatted;
    } catch (err) {
      await cleanupUploadedAvatar();
      await StorageService.cleanupDirectUploads(directAvatars);
      throw err;
    }
  }
}
