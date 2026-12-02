import { Request, Response, NextFunction } from 'express';
import { DashboardService } from '../services/dashboard.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

export class DashboardController {
  /**
   * GET /api/dashboard/badges?view=admin|student
   * Trả về nhanh các con số huy hiệu trên Sidebar trong 1 lần gọi duy nhất
   */
  static async getSidebarBadges(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const view = typeof req.query.view === 'string' ? req.query.view : undefined;
      const data = await DashboardService.getSidebarBadges(req.user, view);
      ApiResponseBuilder.success(res, data, 'Lấy số lượng huy hiệu Sidebar thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dashboard/admin?month=YYYY-MM
   * Tổng quan quản lý trung tâm thực tế cho Giáo viên (Admin)
   */
  static async getAdminOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const month = typeof req.query.month === 'string' ? req.query.month : undefined;
      const data = await DashboardService.getAdminOverview(month);
      ApiResponseBuilder.success(res, data, 'Lấy dữ liệu tổng quan Admin thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dashboard/student
   * Tổng quan học tập cá nhân cho Học sinh
   */
  static async getStudentOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await DashboardService.getStudentOverview(req.user);
      ApiResponseBuilder.success(res, data, 'Lấy dữ liệu tổng quan Học sinh thành công');
    } catch (error) {
      next(error);
    }
  }
}
