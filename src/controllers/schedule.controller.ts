import { Request, Response, NextFunction } from 'express';
import { ScheduleService } from '../services/schedule.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

export class ScheduleController {
  /**
   * GET /api/schedules
   * Lấy danh sách lịch học (tự động phân quyền theo Admin hoặc Học sinh)
   */
  static async getSchedules(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await ScheduleService.getSchedules(req.user);
      ApiResponseBuilder.success(res, items, 'Lấy danh sách lịch học thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/schedules
   * Tạo lịch dạy cố định mới (Chỉ Admin)
   */
  static async createSchedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const created = await ScheduleService.createSchedule(req.body);
      ApiResponseBuilder.created(res, created, 'Tạo lịch dạy cố định thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/schedules/:id
   * Cập nhật lịch dạy cố định (Chỉ Admin)
   */
  static async updateSchedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await ScheduleService.updateSchedule(req.params.id, req.body);
      ApiResponseBuilder.success(res, updated, 'Cập nhật lịch dạy thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/schedules/:id
   * Kết thúc / Xóa lịch dạy cố định từ hôm nay trở đi (Chỉ Admin)
   */
  static async deleteSchedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await ScheduleService.deleteSchedule(req.params.id);
      ApiResponseBuilder.success(
        res,
        result,
        `Đã kết thúc lịch dạy của ${result.className} từ hôm nay`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/schedules/:id/cancel-date
   * Báo nghỉ hoặc mở lại riêng một buổi học lẻ (Chỉ Admin)
   */
  static async toggleCancelDate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { date, cancelled } = req.body;
      const updated = await ScheduleService.toggleCancelSessionDate(
        req.params.id,
        date,
        cancelled
      );
      ApiResponseBuilder.success(
        res,
        updated,
        cancelled
          ? `Đã báo nghỉ buổi học ngày ${date}`
          : `Đã mở lại buổi học ngày ${date}`
      );
    } catch (error) {
      next(error);
    }
  }
}
