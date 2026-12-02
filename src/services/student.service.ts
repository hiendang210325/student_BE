import mongoose from 'mongoose';
import { Student, IStudentDocument } from '../models/student.model.js';
import { User } from '../models/user.model.js';
import { RefreshToken } from '../models/refreshToken.model.js';
import { Submission } from '../models/submission.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { TuitionRecord } from '../models/tuition.model.js';
import { Notification } from '../models/notification.model.js';
import { HomeworkService } from './homework.service.js';
import { AppError } from '../utils/apiError.js';
import { PaginatedData } from '../utils/apiResponse.js';
import { APP_ROLES, ACCOUNT_STATUS } from '../config/constants.js';

export interface StudentQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  className?: string;
  status?: string;
  isDeleted?: boolean | string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export class StudentService {
  /**
   * Lấy danh sách học sinh phân trang kết hợp tìm kiếm đa trường và các bộ lọc
   */
  static async getStudents(
    query: StudentQueryParams = {}
  ): Promise<PaginatedData<IStudentDocument>> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));

    // Xây dựng bộ điều kiện lọc dữ liệu
    const filter: Record<string, any> = {};

    // Trạng thái xóa mềm: Mặc định lấy danh sách đang hoạt động (isDeleted: false)
    if (query.isDeleted !== undefined) {
      filter.isDeleted = query.isDeleted === true || query.isDeleted === 'true';
    } else {
      filter.isDeleted = false;
    }

    // Lọc theo lớp học
    if (query.className && query.className !== 'ALL') {
      filter.classes = query.className;
    }

    // Lọc theo trạng thái học sinh (Đang học, Bảo lưu, Nghỉ học)
    if (query.status && query.status !== 'ALL') {
      filter.status = query.status;
    }

    // Tìm kiếm mờ khớp với họ tên, mã học sinh, email hoặc SĐT phụ huynh
    if (query.search && query.search.trim()) {
      const searchRegex = new RegExp(query.search.trim(), 'i');
      filter.$or = [
        { fullName: searchRegex },
        { studentCode: searchRegex },
        { email: searchRegex },
        { parentPhone: searchRegex },
        { classes: searchRegex },
      ];
    }

    // Sắp xếp thứ tự danh sách (mặc định theo ngày tạo mới nhất)
    const sortField = query.sortBy || 'createdAt';
    const sortDirection = query.sortOrder === 'asc' ? 1 : -1;
    const sortOption: Record<string, 1 | -1> = { [sortField]: sortDirection };

    // Đếm tổng bản ghi trước và tự động kẹp trang (clamp) về trang hợp lệ gần nhất
    const total = await Student.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const safeSkip = (safePage - 1) * limit;

    const items = await Student.find(filter).sort(sortOption).skip(safeSkip).limit(limit);

    return {
      items,
      total,
      page: safePage,
      limit,
      totalPages,
    };
  }

  /**
   * Tìm kiếm học sinh theo ID MongoDB hoặc mã học sinh (studentCode)
   */
  static async getStudentById(idOrCode: string): Promise<IStudentDocument> {
    let student: IStudentDocument | null = null;

    if (mongoose.Types.ObjectId.isValid(idOrCode)) {
      student = await Student.findById(idOrCode);
    }

    if (!student) {
      student = await Student.findOne({ studentCode: idOrCode.toUpperCase() });
    }

    if (!student) {
      throw AppError.notFound(`Không tìm thấy thông tin học sinh với mã/ID: ${idOrCode}`);
    }

    return student;
  }

  /**
   * Tạo mới học sinh với cơ chế tự động sinh mã học sinh và tự động cấp tài khoản đăng nhập (role: 'user')
   */
  static async createStudent(data: any): Promise<IStudentDocument> {
    let code = data.studentCode ? data.studentCode.trim().toUpperCase() : '';

    if (!code) {
      // Tự động sinh mã học sinh mới dạng HSxxxx
      const count = await Student.countDocuments();
      let candidateNum = count + 1;
      code = `HS${String(candidateNum).padStart(4, '0')}`;
      while (await Student.exists({ studentCode: code })) {
        candidateNum += 1;
        code = `HS${String(candidateNum).padStart(4, '0')}`;
      }
    }

    const existing = await Student.findOne({ studentCode: code });
    if (existing) {
      throw AppError.conflict(`Mã học sinh "${code}" đã tồn tại trên hệ thống.`);
    }

    const student = await Student.create({
      ...data,
      studentCode: code,
      isDeleted: false,
    });

    // Tự động khởi tạo tài khoản đăng nhập User (role: 'user') cho học sinh nếu chưa có
    const studentEmail =
      student.email && student.email.trim()
        ? student.email.trim().toLowerCase()
        : `${code.toLowerCase()}@lopvan.edu.vn`;

    const existingAccount = await User.findOne({
      $or: [{ studentCode: code }, { email: studentEmail }, { username: code.toLowerCase() }],
    });

    if (!existingAccount) {
      await User.create({
        username: code.toLowerCase(),
        email: studentEmail,
        studentCode: code,
        studentProfile: student._id,
        password: data.password || 'Password123!',
        fullName: student.fullName,
        role: APP_ROLES.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        isActive: true,
        isEmailVerified: true,
        emailVerifiedAt: new Date(),
        phoneNumber: student.parentPhone || '',
      });
    }

    return student;
  }

  /**
   * Cập nhật thông tin chi tiết học sinh và đồng bộ sang tài khoản User liên kết
   */
  static async updateStudent(idOrCode: string, payload: any): Promise<IStudentDocument> {
    const student = await this.getStudentById(idOrCode);
    const oldCode = student.studentCode;

    // Nếu người dùng thay đổi mã học sinh, đảm bảo mã mới chưa bị trùng lặp
    if (payload.studentCode && payload.studentCode.toUpperCase() !== student.studentCode) {
      const codeExists = await Student.findOne({
        studentCode: payload.studentCode.toUpperCase(),
        _id: { $ne: student._id },
      });
      if (codeExists) {
        throw AppError.conflict(`Mã học sinh "${payload.studentCode}" đã được sử dụng.`);
      }
      student.studentCode = payload.studentCode.toUpperCase();
    }

    if (payload.fullName !== undefined) student.fullName = payload.fullName.trim();
    if (payload.email !== undefined) student.email = payload.email.trim().toLowerCase();
    if (payload.gender !== undefined) student.gender = payload.gender;
    if (payload.classes !== undefined) student.classes = payload.classes;
    if (payload.parentPhone !== undefined) student.parentPhone = payload.parentPhone.trim();
    if (payload.status !== undefined) student.status = payload.status;
    if (payload.dateOfBirth !== undefined) student.dateOfBirth = payload.dateOfBirth;
    if (payload.address !== undefined) student.address = payload.address;
    if (payload.academicYear !== undefined) student.academicYear = payload.academicYear;
    if (payload.gpa !== undefined) student.gpa = payload.gpa;
    if (payload.note !== undefined) student.note = payload.note;

    await student.save();

    // Đồng bộ tên và mã học sinh sang các đơn xin nghỉ và phiếu học phí
    await Promise.all([
      LeaveRequest.updateMany(
        { studentId: student._id },
        {
          $set: {
            studentCode: student.studentCode,
            studentName: student.fullName,
          },
        }
      ),
      TuitionRecord.updateMany(
        { studentId: student._id },
        {
          $set: {
            studentCode: student.studentCode,
            studentName: student.fullName,
          },
        }
      ),
    ]);

    // Đồng bộ thông tin sang bảng User nếu học sinh đã có tài khoản
    const linkedUser = await User.findOne({
      $or: [{ studentProfile: student._id }, { studentCode: oldCode }],
    });
    if (linkedUser) {
      linkedUser.studentCode = student.studentCode;
      linkedUser.fullName = student.fullName;
      if (student.email) {
        linkedUser.email = student.email.toLowerCase();
      }
      if (student.address !== undefined) {
        linkedUser.address = student.address;
      }
      if (student.parentPhone && !linkedUser.phoneNumber) {
        linkedUser.phoneNumber = student.parentPhone;
      }
      if (!linkedUser.studentProfile) {
        linkedUser.studentProfile = student._id as any;
      }
      await linkedUser.save({ validateBeforeSave: false });
    }

    return student;
  }

  /**
   * Xóa mềm học sinh: chuyển học sinh vào "Thùng rác" và tạm khóa tài khoản đăng nhập
   */
  static async softDeleteStudent(idOrCode: string): Promise<IStudentDocument> {
    const student = await this.getStudentById(idOrCode);
    if (student.isDeleted) {
      throw AppError.badRequest(`Học sinh "${student.fullName}" đã ở trong thùng rác.`);
    }

    const now = new Date();
    const formattedDate = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

    student.isDeleted = true;
    student.deletedDate = formattedDate;
    await student.save();

    // Đồng bộ tên và mã học sinh sang các đơn xin nghỉ và phiếu học phí
    await Promise.all([
      LeaveRequest.updateMany(
        { studentId: student._id },
        {
          $set: {
            studentCode: student.studentCode,
            studentName: student.fullName,
          },
        }
      ),
      TuitionRecord.updateMany(
        { studentId: student._id },
        {
          $set: {
            studentCode: student.studentCode,
            studentName: student.fullName,
          },
        }
      ),
    ]);

    // Tạm khóa và đồng bộ trạng thái xóa mềm sang tài khoản User của học sinh
    const linkedUser = await User.findOne({
      $or: [{ studentProfile: student._id }, { studentCode: student.studentCode }],
    });
    if (linkedUser) {
      linkedUser.isDeleted = true;
      linkedUser.deletedAt = new Date();
      linkedUser.status = ACCOUNT_STATUS.LOCKED;
      linkedUser.isActive = false;
      await linkedUser.save({ validateBeforeSave: false });
      await RefreshToken.updateMany(
        { user: linkedUser._id, isRevoked: false },
        { isRevoked: true, revokedAt: new Date(), revokedReason: 'STUDENT_SOFT_DELETED' }
      );
    }

    return student;
  }

  /**
   * Khôi phục học sinh bị xóa mềm từ "Thùng rác" và mở lại tài khoản đăng nhập
   */
  static async restoreStudent(idOrCode: string): Promise<IStudentDocument> {
    const student = await this.getStudentById(idOrCode);
    if (!student.isDeleted) {
      throw AppError.badRequest(`Học sinh "${student.fullName}" không nằm trong thùng rác.`);
    }

    student.isDeleted = false;
    student.deletedDate = undefined;
    student.status = 'Đang học';
    await student.save();

    // Đồng bộ tên và mã học sinh sang các đơn xin nghỉ và phiếu học phí
    await Promise.all([
      LeaveRequest.updateMany(
        { studentId: student._id },
        {
          $set: {
            studentCode: student.studentCode,
            studentName: student.fullName,
          },
        }
      ),
      TuitionRecord.updateMany(
        { studentId: student._id },
        {
          $set: {
            studentCode: student.studentCode,
            studentName: student.fullName,
          },
        }
      ),
    ]);

    const linkedUser = await User.findOne({
      $or: [{ studentProfile: student._id }, { studentCode: student.studentCode }],
    });
    if (linkedUser) {
      linkedUser.isDeleted = false;
      linkedUser.deletedAt = null;
      linkedUser.status = ACCOUNT_STATUS.ACTIVE;
      linkedUser.isActive = true;
      linkedUser.failedLoginAttempts = 0;
      linkedUser.lockUntil = null;
      await linkedUser.save({ validateBeforeSave: false });
    }

    return student;
  }

  /**
   * Xóa vĩnh viễn học sinh khỏi cơ sở dữ liệu và xóa tài khoản User liên kết
   */
  static async permanentDeleteStudent(idOrCode: string): Promise<void> {
    const student = await this.getStudentById(idOrCode);
    const linkedUser = await User.findOne({
      $or: [{ studentProfile: student._id }, { studentCode: student.studentCode }],
    });

    if (linkedUser) {
      await RefreshToken.deleteMany({ user: linkedUser._id });
      await User.findByIdAndDelete(linkedUser._id);
    }

    const studentSubmissions = await Submission.find({ studentId: student._id }).lean();
    const photoStoredNames = studentSubmissions.flatMap((s) =>
      (s.photos || []).map((p) => p.storedName)
    );
    await Promise.all([
      Submission.deleteMany({ studentId: student._id }),
      LeaveRequest.deleteMany({ studentId: student._id }),
      TuitionRecord.deleteMany({ studentId: student._id }),
      Notification.updateMany(
        { recipientStudentIds: student._id },
        {
          $pull: {
            recipientStudentIds: student._id,
            readByStudentIds: student._id,
          },
        }
      ),
    ]);
    await HomeworkService.safeDeleteDiskFilesIfUnused(photoStoredNames);

    await Student.findByIdAndDelete(student._id);
  }

  /**
   * Tổng hợp dữ liệu thống kê số lượng học sinh cho bảng điều khiển và các huy hiệu
   */
  static async getStats(): Promise<{
    activeCount: number;
    trashCount: number;
    studyingCount: number;
    reservedCount: number;
    leaveCount: number;
    classes: string[];
  }> {
    const [activeCount, trashCount, studyingCount, reservedCount, leaveCount, distinctClasses] =
      await Promise.all([
        Student.countDocuments({ isDeleted: false }),
        Student.countDocuments({ isDeleted: true }),
        Student.countDocuments({ isDeleted: false, status: 'Đang học' }),
        Student.countDocuments({ isDeleted: false, status: 'Bảo lưu' }),
        Student.countDocuments({ isDeleted: false, status: 'Nghỉ học' }),
        Student.distinct('classes', { isDeleted: false }),
      ]);

    const classes = (distinctClasses as string[])
      .filter((c) => typeof c === 'string' && c.trim().length > 0)
      .sort((a, b) => a.localeCompare(b, 'vi'));

    return {
      activeCount,
      trashCount,
      studyingCount,
      reservedCount,
      leaveCount,
      classes,
    };
  }
}
