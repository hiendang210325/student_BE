import { Request, Response, NextFunction } from 'express';
import { User } from '../models/user.model.js';
import { Student } from '../models/student.model.js';
import { ClassRoom } from '../models/class.model.js';
import { RefreshToken } from '../models/refreshToken.model.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';
import { AppError } from '../utils/apiError.js';
import { APP_ROLES, ACCOUNT_STATUS } from '../config/constants.js';
import { MailService } from '../services/mail.service.js';

export class AccountController {
  /**
   * 1. GET /api/accounts
   * Lấy danh sách tài khoản kèm thống kê và bộ lọc nâng cao
   */
  static async getAccounts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
      const search = (req.query.search as string || '').trim();
      const status = req.query.status as string;
      const role = (req.query.role as string) || APP_ROLES.USER;
      const className = (req.query.className as string || '').trim();

      const filter: Record<string, unknown> = {};

      // Xử lý bộ lọc Xóa mềm (Thùng rác vs Tài khoản hiện hành)
      const isTrash = req.query.tab === 'trash' || req.query.isDeleted === 'true';
      if (isTrash) {
        filter.isDeleted = true;
      } else {
        filter.isDeleted = { $ne: true };
      }

      if (role && role !== 'all') {
        filter.role = role.toLowerCase();
      }

      if (status && status !== 'all') {
        const s = status.toLowerCase();
        if (s === 'unverified' || s === 'chưa kích hoạt') {
          filter.isEmailVerified = false;
        } else if (s === 'locked' || s === 'tạm khóa') {
          filter.status = ACCOUNT_STATUS.LOCKED;
        } else if (s === 'active' || s === 'hoạt động') {
          filter.status = ACCOUNT_STATUS.ACTIVE;
          filter.isEmailVerified = true;
        } else {
          filter.status = s;
        }
      }

      if (search) {
        const regex = new RegExp(search, 'i');
        filter.$or = [
          { fullName: regex },
          { email: regex },
          { username: regex },
          { studentCode: regex },
        ];
      }

      // Lọc theo lớp học TRƯỚC khi đếm total và phân trang skip/limit
      if (className && className !== 'all') {
        const matchingStudents = await Student.find({
          isDeleted: false,
          $or: [{ classes: className }, { className }],
        })
          .select('_id studentCode')
          .lean();

        const matchedProfileIds = matchingStudents.map((s) => s._id);
        const matchedCodes = matchingStudents
          .map((s) => s.studentCode)
          .filter((code): code is string => Boolean(code));

        const classCondition = {
          $or: [
            { studentProfile: { $in: matchedProfileIds } },
            { studentCode: { $in: matchedCodes } },
          ],
        };

        if (filter.$or) {
          const searchOr = filter.$or;
          delete filter.$or;
          filter.$and = [{ $or: searchOr }, classCondition];
        } else {
          Object.assign(filter, classCondition);
        }
      }

      // Đếm số lượng theo trạng thái để hiển thị trên các thẻ thống kê KPI (loại trừ tài khoản trong thùng rác)
      const [
        totalAccounts,
        activeCount,
        lockedCount,
        unverifiedCount,
        trashCount,
        distinctStudentClasses,
        distinctRoomClasses,
      ] = await Promise.all([
        User.countDocuments({ role: APP_ROLES.USER, isDeleted: { $ne: true } }),
        User.countDocuments({ role: APP_ROLES.USER, status: ACCOUNT_STATUS.ACTIVE, isDeleted: { $ne: true } }),
        User.countDocuments({ role: APP_ROLES.USER, status: ACCOUNT_STATUS.LOCKED, isDeleted: { $ne: true } }),
        User.countDocuments({ role: APP_ROLES.USER, isEmailVerified: false, isDeleted: { $ne: true } }),
        User.countDocuments({ role: APP_ROLES.USER, isDeleted: true }),
        Student.distinct('classes', { isDeleted: false }),
        ClassRoom.distinct('name'),
      ]);

      const availableClasses = Array.from(
        new Set([...(distinctStudentClasses as string[]), ...(distinctRoomClasses as string[])])
      )
        .filter((c) => typeof c === 'string' && c.trim().length > 0 && c !== 'Chưa xếp lớp')
        .sort((a, b) => a.localeCompare(b, 'vi'));

      const total = await User.countDocuments(filter);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const skip = (safePage - 1) * limit;

      const users = await User.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('studentProfile')
        .lean();

      // Lấy thông tin lớp học và phụ huynh từ Student collection cho những user chưa liên kết
      const studentCodes = users
        .map((u) => u.studentCode)
        .filter((code): code is string => Boolean(code));

      const students = await Student.find({ studentCode: { $in: studentCodes } })
        .select('studentCode classes className parentPhone')
        .lean();

      const studentMap = new Map(students.map((s) => [s.studentCode, s]));

      const enrichedUsers = users.map((u) => {
        const studentInfo = u.studentCode ? studentMap.get(u.studentCode) : null;
        return {
          id: u._id.toString(),
          username: u.username,
          email: u.email,
          studentCode: u.studentCode || null,
          fullName: u.fullName,
          role: u.role,
          status: u.status,
          isActive: u.isActive,
          isEmailVerified: u.isEmailVerified,
          phoneNumber: u.phoneNumber || studentInfo?.parentPhone || '',
          classes: studentInfo?.classes || [],
          className: studentInfo?.className || (studentInfo?.classes?.[0] || ''),
          lastLoginAt: u.lastLoginAt || null,
          isDeleted: Boolean(u.isDeleted),
          deletedAt: u.deletedAt || null,
          createdAt: u.createdAt,
        };
      });

      ApiResponseBuilder.success(
        res,
        {
          items: enrichedUsers,
          total,
          page: safePage,
          limit,
          totalPages,
          stats: {
            total: totalAccounts,
            active: activeCount,
            locked: lockedCount,
            unverified: unverifiedCount,
            trash: trashCount,
            classes: availableClasses,
          },
        },
        'Lấy danh sách tài khoản thành công'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 2. POST /api/accounts
   * Admin tạo tài khoản cho học sinh và tùy chọn gửi email thông báo
   */
  static async createAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        fullName,
        studentCode,
        email,
        password,
        phoneNumber,
        className,
        sendEmail = true,
      } = req.body;

      if (!fullName || !fullName.trim() || !studentCode || !studentCode.trim()) {
        throw AppError.badRequest('Vui lòng điền đầy đủ Họ và tên và Mã học sinh.');
      }

      if (!password || password.trim().length < 6) {
        throw AppError.badRequest('Vui lòng nhập mật khẩu cho học sinh (tối thiểu 6 ký tự).');
      }

      const cleanCode = studentCode.trim().toUpperCase();
      const cleanEmail =
        email && typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : undefined;
      const cleanUsername = cleanCode.toLowerCase();
      const rawPassword = password.trim();

      // Kiểm tra định dạng email nếu có cung cấp
      if (cleanEmail) {
        const emailRegex = /^\S+@\S+\.\S+$/;
        if (!emailRegex.test(cleanEmail)) {
          throw AppError.badRequest('Định dạng email không hợp lệ.');
        }
      }

      // Kiểm tra trùng lặp email hoặc mã học sinh
      const orConditions: Record<string, unknown>[] = [
        { studentCode: cleanCode },
        { username: cleanUsername },
      ];
      if (cleanEmail) {
        orConditions.push({ email: cleanEmail });
      }

      const existingUser = await User.findOne({ $or: orConditions });

      if (existingUser) {
        if (cleanEmail && existingUser.email === cleanEmail) {
          throw AppError.conflict('Địa chỉ email này đã được sử dụng cho một tài khoản khác.');
        }
        if (existingUser.studentCode === cleanCode) {
          throw AppError.conflict(`Mã học sinh ${cleanCode} đã tồn tại tài khoản trong hệ thống.`);
        }
      }

      const cleanClassName =
        className && typeof className === 'string' && className.trim()
          ? className.trim()
          : '';

      // Tìm hoặc tạo hồ sơ học sinh tương ứng
      let student = await Student.findOne({ studentCode: cleanCode });
      if (!student) {
        student = await Student.create({
          studentCode: cleanCode,
          fullName: fullName.trim(),
          email: cleanEmail || '',
          parentPhone: phoneNumber || '',
          classes: cleanClassName ? [cleanClassName] : [],
          className: cleanClassName || 'Chưa xếp lớp',
          gender: 'Nữ',
          status: 'Đang học',
          academicYear: '2026-2027',
          isDeleted: false,
        });
      }

      // Lưu mật khẩu thô (rawPassword) để userSchema.pre('save') trong user.model.ts tự động băm BCrypt đúng 1 lần
      const newUser = await User.create({
        username: cleanUsername,
        ...(cleanEmail
          ? { email: cleanEmail, isEmailVerified: true, emailVerifiedAt: new Date() }
          : { isEmailVerified: false }),
        studentCode: cleanCode,
        studentProfile: student._id,
        password: rawPassword,
        fullName: fullName.trim(),
        role: APP_ROLES.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        isActive: true,
        phoneNumber: phoneNumber || student.parentPhone || '',
      });

      // Gửi email thông tin đăng nhập nếu học sinh có email và được kích hoạt gửi
      let emailSent = false;
      if (sendEmail && cleanEmail) {
        emailSent = await MailService.sendStudentWelcomeEmail({
          to: cleanEmail,
          fullName: fullName.trim(),
          studentCode: cleanCode,
          password: rawPassword,
        });
      }

      ApiResponseBuilder.created(
        res,
        {
          user: {
            id: newUser._id.toString(),
            username: newUser.username,
            email: newUser.email || '',
            studentCode: newUser.studentCode,
            fullName: newUser.fullName,
            role: newUser.role,
            status: newUser.status,
            createdAt: newUser.createdAt,
          },
          temporaryPassword: rawPassword,
          emailSent,
        },
        'Khởi tạo tài khoản học sinh thành công'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 3. POST /api/accounts/:id/send-credentials
   * Gửi lại thông tin tài khoản và hướng dẫn đăng nhập đến email học sinh
   */
  static async sendCredentials(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { customPassword } = req.body;

      const user = await User.findById(id);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      if (!user.email) {
        throw AppError.badRequest('Tài khoản này chưa có email. Vui lòng cập nhật email trước khi gửi thông tin.');
      }

      const emailSent = await MailService.sendStudentWelcomeEmail({
        to: user.email,
        fullName: user.fullName,
        studentCode: user.studentCode || user.username.toUpperCase(),
        password: customPassword || undefined,
      });

      ApiResponseBuilder.success(
        res,
        { emailSent },
        emailSent
          ? `Đã gửi thông tin đăng nhập tới hòm thư ${user.email}`
          : `Không thể gửi email đến ${user.email}. Vui lòng kiểm tra cấu hình hòm thư.`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 4. POST /api/accounts/:id/reset-password
   * Đặt lại mật khẩu mới cho học sinh và thu hồi phiên cũ
   */
  static async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { newPassword, sendEmail = true } = req.body;

      const user = await User.findById(id);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      const rawPassword =
        newPassword && newPassword.trim().length >= 6
          ? newPassword.trim()
          : `VanChiVan@${Math.floor(1000 + Math.random() * 9000)}`;

      // Gán rawPassword trực tiếp để userSchema.pre('save') tự băm BCrypt 1 lần duy nhất
      user.password = rawPassword;
      user.passwordChangedAt = new Date();
      user.status = ACCOUNT_STATUS.ACTIVE;
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
      await user.save();

      // Thu hồi toàn bộ Refresh Token của học sinh này trên tất cả các thiết bị
      await RefreshToken.updateMany({ user: user._id, isRevoked: false }, { isRevoked: true });

      let emailSent = false;
      if (sendEmail && user.email) {
        emailSent = await MailService.sendStudentWelcomeEmail({
          to: user.email,
          fullName: user.fullName,
          studentCode: user.studentCode || user.username.toUpperCase(),
          password: rawPassword,
        });
      }

      ApiResponseBuilder.success(
        res,
        {
          temporaryPassword: rawPassword,
          emailSent,
        },
        'Đặt lại mật khẩu tài khoản thành công'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 5. PATCH /api/accounts/:id/status
   * Khóa hoặc Mở khóa tài khoản học sinh
   */
  static async toggleStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { status } = req.body;

      const user = await User.findById(id);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      if (user.role === APP_ROLES.ADMIN) {
        throw AppError.forbidden('Không được phép khóa tài khoản Quản trị viên/Giáo viên chính.');
      }

      user.status = status;
      if (status === ACCOUNT_STATUS.ACTIVE) {
        user.lockUntil = null;
        user.failedLoginAttempts = 0;
      } else if (status === ACCOUNT_STATUS.LOCKED) {
        // Thu hồi toàn bộ phiên đăng nhập khi tài khoản bị khóa
        await RefreshToken.updateMany({ user: user._id, isRevoked: false }, { isRevoked: true });
      }

      await user.save();

      ApiResponseBuilder.success(
        res,
        {
          id: user._id.toString(),
          status: user.status,
        },
        `Đã cập nhật trạng thái tài khoản thành: ${status}`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 6. DELETE /api/accounts/:id
   * XÓA MỀM (Soft Delete): Chuyển tài khoản học sinh vào thùng rác
   */
  static async softDeleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;

      const user = await User.findById(id);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      if (user.role === APP_ROLES.ADMIN) {
        throw AppError.forbidden('Không được phép xóa tài khoản Quản trị viên/Giáo viên chính.');
      }

      user.isDeleted = true;
      user.deletedAt = new Date();
      user.isActive = false;
      user.status = ACCOUNT_STATUS.LOCKED;
      await user.save();

      // Đồng bộ xóa mềm sang hồ sơ Student liên kết
      const now = new Date();
      const formattedDate = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      const studentOrConditions: Record<string, unknown>[] = [];
      if (user.studentProfile) studentOrConditions.push({ _id: user.studentProfile });
      if (user.studentCode) studentOrConditions.push({ studentCode: user.studentCode });
      if (studentOrConditions.length > 0) {
        await Student.updateMany(
          { $or: studentOrConditions },
          { isDeleted: true, deletedDate: formattedDate }
        );
      }

      // Thu hồi toàn bộ Refresh Token của học sinh trên mọi thiết bị
      await RefreshToken.updateMany({ user: user._id, isRevoked: false }, { isRevoked: true });

      ApiResponseBuilder.success(
        res,
        {
          id: user._id.toString(),
          isDeleted: true,
          deletedAt: user.deletedAt,
        },
        `Đã chuyển tài khoản học sinh "${user.fullName}" vào thùng rác`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Alias xóa mềm để tương thích với DELETE /api/accounts/:id cũ
   */
  static deleteAccount = AccountController.softDeleteAccount;

  /**
   * 7. PATCH /api/accounts/:id/restore
   * KHÔI PHỤC: Khôi phục tài khoản học sinh từ thùng rác về trạng thái hoạt động
   */
  static async restoreAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;

      const user = await User.findById(id);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      user.isDeleted = false;
      user.deletedAt = null;
      user.isActive = true;
      user.status = ACCOUNT_STATUS.ACTIVE;
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
      await user.save();

      // Đồng bộ khôi phục sang hồ sơ Student liên kết
      const studentOrConditions: Record<string, unknown>[] = [];
      if (user.studentProfile) studentOrConditions.push({ _id: user.studentProfile });
      if (user.studentCode) studentOrConditions.push({ studentCode: user.studentCode });
      if (studentOrConditions.length > 0) {
        await Student.updateMany(
          { $or: studentOrConditions },
          { $set: { isDeleted: false, status: 'Đang học' }, $unset: { deletedDate: '' } }
        );
      }

      ApiResponseBuilder.success(
        res,
        {
          id: user._id.toString(),
          isDeleted: false,
          status: user.status,
        },
        `Đã khôi phục tài khoản học sinh "${user.fullName}" thành công`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 8. DELETE /api/accounts/:id/permanent
   * XÓA VĨNH VIỄN: Xóa hẳn tài khoản và toàn bộ token khỏi cơ sở dữ liệu (Không thể hoàn tác)
   */
  static async permanentDeleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;

      const user = await User.findById(id);
      if (!user) {
        throw AppError.notFound('Không tìm thấy tài khoản người dùng.');
      }

      if (user.role === APP_ROLES.ADMIN) {
        throw AppError.forbidden('Không được phép xóa tài khoản Quản trị viên.');
      }

      // Xóa luôn hồ sơ Student liên kết cùng tài khoản và token
      const studentOrConditions: Record<string, unknown>[] = [];
      if (user.studentProfile) studentOrConditions.push({ _id: user.studentProfile });
      if (user.studentCode) studentOrConditions.push({ studentCode: user.studentCode });

      await Promise.all([
        User.findByIdAndDelete(id),
        RefreshToken.deleteMany({ user: id }),
        studentOrConditions.length > 0
          ? Student.deleteMany({ $or: studentOrConditions })
          : Promise.resolve(),
      ]);

      ApiResponseBuilder.success(
        res,
        null,
        `Đã xóa vĩnh viễn tài khoản "${user.fullName}" khỏi hệ thống dữ liệu`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 9. GET /api/accounts/trash
   * Lấy danh sách các tài khoản học sinh đang nằm trong thùng rác
   */
  static async getTrashAccounts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 10));
      const search = (req.query.search as string || '').trim();

      const filter: Record<string, unknown> = {
        role: APP_ROLES.USER,
        isDeleted: true,
      };

      if (search) {
        const regex = new RegExp(search, 'i');
        filter.$or = [
          { fullName: regex },
          { email: regex },
          { username: regex },
          { studentCode: regex },
        ];
      }

      const total = await User.countDocuments(filter);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const skip = (safePage - 1) * limit;

      const users = await User.find(filter)
        .sort({ deletedAt: -1, updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('studentProfile')
        .lean();

      const studentCodes = users
        .map((u) => u.studentCode)
        .filter((code): code is string => Boolean(code));

      const students = await Student.find({ studentCode: { $in: studentCodes } })
        .select('studentCode classes className parentPhone')
        .lean();

      const studentMap = new Map(students.map((s) => [s.studentCode, s]));

      const items = users.map((u) => {
        const studentInfo = u.studentCode ? studentMap.get(u.studentCode) : null;
        const deletedDateStr = u.deletedAt
          ? new Date(u.deletedAt).toLocaleDateString('vi-VN', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            })
          : new Date(u.updatedAt).toLocaleDateString('vi-VN', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            });

        return {
          id: u._id.toString(),
          name: u.fullName,
          code: u.studentCode || u.username.toUpperCase(),
          email: u.email,
          phone: u.phoneNumber || studentInfo?.parentPhone || '',
          className: studentInfo?.className || (studentInfo?.classes?.[0] || 'Chưa xếp lớp'),
          deletedDate: deletedDateStr,
        };
      });

      ApiResponseBuilder.success(
        res,
        {
          items,
          total,
          page: safePage,
          limit,
          totalPages,
        },
        'Lấy danh sách thùng rác thành công'
      );
    } catch (error) {
      next(error);
    }
  }
}
