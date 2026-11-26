import { Request, Response, NextFunction } from 'express';
import { LeaveRequestService } from '../services/leaveRequest.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

export class LeaveRequestController {
  /**
   * GET /api/leave-requests/my
   * Học sinh lấy thông tin gửi đơn, gợi ý buổi học sắp tới và danh sách đơn đã gửi
   */
  static async getMyLeaveRequests(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await LeaveRequestService.getMyLeaveRequests(req.user);
      ApiResponseBuilder.success(res, data, 'Lấy danh sách đơn xin nghỉ thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/leave-requests
   * Học sinh tạo đơn xin nghỉ học mới
   */
  static async createLeaveRequest(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const created = await LeaveRequestService.createLeaveRequest(req.body, req.user);
      ApiResponseBuilder.created(res, created, 'Đã gửi đơn xin nghỉ tới giáo viên!');
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/leave-requests/:id/cancel
   * Học sinh rút lại đơn xin nghỉ khi đang Chờ duyệt
   */
  static async cancelMyLeaveRequest(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await LeaveRequestService.cancelMyLeaveRequest(
        req.params.id,
        req.user
      );
      ApiResponseBuilder.success(
        res,
        result,
        `Đã rút lại đơn xin nghỉ lớp ${result.className}`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/leave-requests
   * Admin lấy danh sách đơn xin nghỉ theo bộ lọc trạng thái, lớp học & phân trang
   */
  static async getAdminLeaveRequests(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await LeaveRequestService.getAdminLeaveRequests({
        status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
        className:
          typeof req.query.className === 'string' ? req.query.className : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 12,
      });
      ApiResponseBuilder.success(res, result, 'Lấy danh sách đơn xin nghỉ thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/leave-requests/:id/review
   * Admin duyệt hoặc từ chối đơn xin nghỉ kèm lời nhắn phản hồi
   */
  static async reviewLeaveRequest(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const updated = await LeaveRequestService.reviewLeaveRequest(
        req.params.id,
        req.body,
        req.user
      );
      ApiResponseBuilder.success(
        res,
        updated,
        req.body.status === 'APPROVED'
          ? `Đã duyệt đơn xin nghỉ của ${updated.studentName}`
          : `Đã từ chối đơn xin nghỉ của ${updated.studentName}`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/leave-requests/:id
   * Admin xóa đơn xin nghỉ cũ
   */
  static async deleteLeaveRequest(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await LeaveRequestService.deleteLeaveRequest(req.params.id);
      ApiResponseBuilder.success(
        res,
        result,
        `Đã xóa đơn xin nghỉ của ${result.studentName}`
      );
    } catch (error) {
      next(error);
    }
  }
}
