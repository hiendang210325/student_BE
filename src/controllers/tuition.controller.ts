import { Request, Response, NextFunction } from 'express';
import { TuitionService } from '../services/tuition.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

const getCurrentMonthYear = () => {
  const now = new Date();
  return {
    month: now.getMonth() + 1,
    year: now.getFullYear(),
  };
};

export class TuitionController {
  /**
   * GET /api/tuition/my
   * Học sinh / Phụ huynh lấy danh sách phiếu học phí của mình
   */
  static async getMyTuitionSlips(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await TuitionService.getMyTuitionSlips(req.user);
      ApiResponseBuilder.success(res, data, 'Lấy danh sách phiếu học phí thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/tuition/classes?month=&year=
   * Admin lấy tổng quan học phí của tất cả các lớp trong tháng
   */
  static async getClassesOverview(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const fallback = getCurrentMonthYear();
      const month = Math.min(12, Math.max(1, Number(req.query.month) || fallback.month));
      const year = Math.min(
        2100,
        Math.max(2020, Number(req.query.year) || fallback.year)
      );

      const data = await TuitionService.getClassesTuitionOverview(month, year);
      ApiResponseBuilder.success(res, data, 'Lấy tổng quan học phí các lớp thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/tuition/classes/:classId?month=&year=
   * Admin lấy chi tiết học phí từng học sinh trong lớp kèm số buổi chuyên cần
   */
  static async getClassDetail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const fallback = getCurrentMonthYear();
      const month = Math.min(12, Math.max(1, Number(req.query.month) || fallback.month));
      const year = Math.min(
        2100,
        Math.max(2020, Number(req.query.year) || fallback.year)
      );

      const data = await TuitionService.getClassTuitionDetail(
        req.params.classId,
        month,
        year
      );
      ApiResponseBuilder.success(res, data, 'Lấy chi tiết học phí lớp học thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/tuition/classes/:classId/students/:studentId
   * Admin lưu / cập nhật phiếu học phí cho 1 học sinh
   */
  static async upsertStudentTuition(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const saved = await TuitionService.upsertStudentTuition(
        req.params.classId,
        req.params.studentId,
        req.body
      );
      ApiResponseBuilder.success(res, saved, 'Đã lưu phiếu học phí thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/tuition/classes/:classId/bulk-apply
   * Admin áp mức học phí nhanh cho cả lớp
   */
  static async bulkApplyTuition(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await TuitionService.bulkApplyClassTuition(
        req.params.classId,
        req.body
      );
      ApiResponseBuilder.success(
        res,
        result,
        `Đã áp dụng học phí cho ${result.appliedCount} học sinh`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/tuition/records/:recordId/status
   * Admin xác nhận Đã đóng / Chờ đóng
   */
  static async updatePaymentStatus(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const updated = await TuitionService.updatePaymentStatus(
        req.params.recordId,
        req.body.status,
        req.body.paymentMethod
      );
      ApiResponseBuilder.success(
        res,
        updated,
        req.body.status === 'PAID'
          ? 'Đã xác nhận thu học phí thành công'
          : 'Đã chuyển về trạng thái Chờ đóng'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/tuition/records/:recordId/send-email
   * Admin gửi thông báo Phiếu học phí qua Email
   */
  static async sendTuitionEmail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await TuitionService.sendTuitionSlipEmail(req.params.recordId);
      ApiResponseBuilder.success(
        res,
        result,
        `Đã gửi phiếu học phí tới hộp thư ${result.email}`
      );
    } catch (error) {
      next(error);
    }
  }
}
