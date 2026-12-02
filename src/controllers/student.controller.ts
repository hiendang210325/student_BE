import { Request, Response, NextFunction } from 'express';
import { StudentService } from '../services/student.service.js';
import { ClassService } from '../services/class.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';
import { APP_ROLES } from '../config/constants.js';
import { AppError } from '../utils/apiError.js';

export class StudentController {
  /**
   * GET /api/students
   * Hỗ trợ danh sách đang hoạt động, thùng rác (isDeleted=true), tìm kiếm, lọc theo tên lớp, trạng thái và phân trang
   */
  static async getStudents(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await StudentService.getStudents(req.query);
      ApiResponseBuilder.paginated(res, data, 'Lấy danh sách học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/students/stats
   * Lấy thống kê số lượng học sinh
   */
  static async getStats(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const stats = await StudentService.getStats();
      ApiResponseBuilder.success(res, stats, 'Lấy thống kê số lượng học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/students/:id
   * Lấy thông tin chi tiết học sinh theo ID hoặc mã học sinh
   * - Giáo viên ('admin') có thể xem mọi học sinh
   * - Học sinh ('user') chỉ có thể xem hồ sơ của chính mình
   */
  static async getStudentById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const student = await StudentService.getStudentById(req.params.id);

      if (req.user?.role === APP_ROLES.USER) {
        const isOwnProfile =
          (req.user.studentCode &&
            student.studentCode.toUpperCase() === req.user.studentCode.toUpperCase()) ||
          (req.user.email && student.email.toLowerCase() === req.user.email.toLowerCase());

        if (!isOwnProfile) {
          throw AppError.forbidden('Bạn chỉ có quyền xem thông tin hồ sơ của chính mình.');
        }
      }

      ApiResponseBuilder.success(res, student, 'Lấy thông tin học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/students/:id/attendance?month=all|YYYY-MM&className=...
   * Lấy toàn bộ lịch sử các ngày đi học / điểm danh của một học sinh
   */
  static async getStudentAttendance(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const student = await StudentService.getStudentById(req.params.id);

      if (req.user?.role === APP_ROLES.USER) {
        const isOwnProfile =
          (req.user.studentCode &&
            student.studentCode.toUpperCase() === req.user.studentCode.toUpperCase()) ||
          (req.user.email && student.email.toLowerCase() === req.user.email.toLowerCase());

        if (!isOwnProfile) {
          throw AppError.forbidden('Bạn chỉ có quyền xem lịch sử điểm danh của chính mình.');
        }
      }

      const month = typeof req.query.month === 'string' ? req.query.month : 'all';
      const className = typeof req.query.className === 'string' ? req.query.className : 'all';
      const data = await ClassService.buildStudentAttendanceData(student, {
        month,
        className,
      });

      ApiResponseBuilder.success(res, data, 'Lấy lịch sử điểm danh học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/students
   * Thêm mới một học sinh
   */
  static async createStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const student = await StudentService.createStudent(req.body);
      ApiResponseBuilder.created(res, student, 'Thêm mới học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/students/:id
   * Cập nhật thông tin học sinh
   */
  static async updateStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const student = await StudentService.updateStudent(req.params.id, req.body);
      ApiResponseBuilder.success(res, student, 'Cập nhật thông tin học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/students/:id
   * Xóa mềm: chuyển học sinh vào "Thùng rác"
   */
  static async softDeleteStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const student = await StudentService.softDeleteStudent(req.params.id);
      ApiResponseBuilder.success(
        res,
        student,
        `Đã chuyển học sinh "${student.fullName}" vào thùng rác thành công`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/students/:id/restore
   * Khôi phục học sinh từ "Thùng rác"
   */
  static async restoreStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const student = await StudentService.restoreStudent(req.params.id);
      ApiResponseBuilder.success(
        res,
        student,
        `Đã khôi phục học sinh "${student.fullName}" về danh sách lớp học thành công`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/students/:id/permanent
   * Xóa vĩnh viễn học sinh khỏi cơ sở dữ liệu
   */
  static async permanentDeleteStudent(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      await StudentService.permanentDeleteStudent(req.params.id);
      ApiResponseBuilder.success(res, null, 'Đã xóa vĩnh viễn học sinh khỏi cơ sở dữ liệu');
    } catch (error) {
      next(error);
    }
  }
}
