import { Request, Response, NextFunction } from 'express';
import { ClassService } from '../services/class.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

export class ClassController {
  /**
   * GET /api/classes
   * Lấy danh sách tất cả các lớp học kèm sĩ số thực tế
   */
  static async getClasses(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const classes = await ClassService.getClasses();
      ApiResponseBuilder.success(res, classes, 'Lấy danh sách lớp học thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/classes
   * Tạo mới một lớp học
   */
  static async createClass(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const created = await ClassService.createClass(req.body);
      ApiResponseBuilder.created(res, created, 'Thêm mới lớp học thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/classes/:id
   * Lấy thông tin chi tiết lớp học theo ID kèm danh sách học sinh
   */
  static async getClassById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const cls = await ClassService.getClassById(req.params.id);
      ApiResponseBuilder.success(res, cls, 'Lấy thông tin chi tiết lớp học thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/classes/:id
   * Cập nhật thông tin lớp học (tên, khối, lịch học, phòng, màu sắc...)
   */
  static async updateClass(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await ClassService.updateClass(req.params.id, req.body);
      ApiResponseBuilder.success(res, updated, 'Cập nhật lớp học thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/classes/:id
   * Xóa một lớp học khỏi hệ thống
   */
  static async deleteClass(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await ClassService.deleteClass(req.params.id);
      ApiResponseBuilder.success(res, result, result.message);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/classes/:id/students
   * Thêm nhiều học sinh vào lớp học
   */
  static async addStudentsToClass(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { studentIds } = req.body;
      const result = await ClassService.addStudentsToClass(req.params.id, studentIds);
      ApiResponseBuilder.success(
        res,
        result,
        `Đã thêm ${result.addedCount} học sinh vào lớp ${result.className}`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/classes/:id/students/:studentId
   * Gỡ một học sinh khỏi lớp học
   */
  static async removeStudentFromClass(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await ClassService.removeStudentFromClass(
        req.params.id,
        req.params.studentId
      );
      ApiResponseBuilder.success(
        res,
        result,
        `Đã gỡ học sinh "${result.studentName}" khỏi lớp ${result.className}`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/classes/my-attendance?month=YYYY-MM&className=...
   * Học sinh xem tổng hợp chuyên cần, lịch tháng và chi tiết từng buổi học của mình
   */
  static async getMyAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const month = typeof req.query.month === 'string' ? req.query.month : undefined;
      const className = typeof req.query.className === 'string' ? req.query.className : undefined;
      const result = await ClassService.getMyAttendance(req.user, { month, className });
      ApiResponseBuilder.success(res, result, 'Lấy dữ liệu điểm danh của học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/classes/:id/attendance?date=YYYY-MM-DD
   * Lấy trạng thái điểm danh theo ngày của lớp học
   */
  static async getAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const date = (req.query.date as string) || today;
      const result = await ClassService.getAttendance(req.params.id, date);
      ApiResponseBuilder.success(res, result, 'Lấy dữ liệu điểm danh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/classes/:id/attendance
   * Lưu trạng thái điểm danh theo ngày của lớp học
   */
  static async saveAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { date, presentStudentIds } = req.body;
      const result = await ClassService.saveAttendance(req.params.id, date, presentStudentIds);
      ApiResponseBuilder.success(res, result, 'Lưu điểm danh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/classes/:id/attendance/student
   * Giáo viên đổi nhanh trạng thái Có mặt / Bỏ điểm danh của 1 học sinh trên 1 ngày cụ thể
   */
  static async toggleSingleStudentAttendance(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { studentId, date, present } = req.body;
      const result = await ClassService.toggleSingleStudentAttendance(
        req.params.id,
        studentId,
        date,
        Boolean(present)
      );
      ApiResponseBuilder.success(
        res,
        result,
        result.present
          ? `Đã đánh dấu Có mặt cho ${result.studentName} ngày ${date}`
          : `Đã bỏ điểm danh Có mặt của ${result.studentName} ngày ${date}`
      );
    } catch (error) {
      next(error);
    }
  }
}
