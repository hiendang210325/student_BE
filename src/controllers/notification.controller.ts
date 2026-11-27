import { Request, Response, NextFunction } from 'express';
import { NotificationService } from '../services/notification.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

export class NotificationController {
  /**
   * GET /api/notifications/my
   * Học sinh lấy danh sách thông báo của mình
   */
  static async getMyNotifications(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await NotificationService.getMyNotifications(req.user);
      ApiResponseBuilder.success(res, data, 'Lấy danh sách thông báo thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/notifications/read-all
   * Học sinh đánh dấu đã đọc tất cả thông báo
   */
  static async markAllRead(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      await NotificationService.markAllMyNotificationsRead(req.user);
      ApiResponseBuilder.success(res, null, 'Đã đánh dấu đọc tất cả thông báo');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/notifications/:id/read
   * Học sinh chuyển trạng thái Đã đọc / Chưa đọc của 1 thông báo
   */
  static async toggleReadState(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      await NotificationService.setStudentNotificationReadState(
        req.params.id,
        Boolean(req.body.read),
        req.user
      );
      ApiResponseBuilder.success(res, null, 'Đã cập nhật trạng thái thông báo');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/notifications
   * Admin lấy lịch sử thông báo & cấu hình Nhắc tự động
   */
  static async getAdminNotifications(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await NotificationService.getAdminNotifications({
        source: typeof req.query.source === 'string' ? req.query.source : 'ALL',
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 8,
      });
      ApiResponseBuilder.success(res, data, 'Lấy lịch sử thông báo thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/notifications/:id
   * Admin xem chi tiết thông báo kèm danh sách học sinh Đã đọc / Chưa đọc
   */
  static async getAdminNotificationDetail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const detail = await NotificationService.getAdminNotificationDetail(
        req.params.id
      );
      ApiResponseBuilder.success(res, detail, 'Lấy chi tiết thông báo thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/notifications
   * Admin soạn & gửi thông báo thủ công
   */
  static async createManualNotification(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const created = await NotificationService.createManualNotification(
        req.body,
        req.user
      );
      const emailSuffix =
        created.emailSentCount > 0
          ? ` (Đã gửi kèm ${created.emailSentCount} Email)`
          : '';
      ApiResponseBuilder.created(
        res,
        created,
        `Đã gửi thông báo thành công tới ${created.recipientStudentIds.length} học sinh${emailSuffix}!`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/notifications/:id
   * Admin xóa 1 thông báo khỏi lịch sử
   */
  static async deleteNotification(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await NotificationService.deleteNotification(req.params.id);
      ApiResponseBuilder.success(
        res,
        result,
        `Đã xóa thông báo "${result.title}"`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/notifications/settings
   * Admin lưu cấu hình Nhắc tự động
   */
  static async updateSettings(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const settings = await NotificationService.updateReminderSettings(req.body);
      ApiResponseBuilder.success(
        res,
        settings,
        'Đã lưu cấu hình Nhắc tự động thành công'
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/notifications/trigger-reminder
   * Admin bấm nút "Gửi nhắc ngay" cho Lịch học hôm nay hoặc Học phí chưa đóng
   */
  static async triggerReminderNow(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (req.body.type === 'SCHEDULE') {
        const result = await NotificationService.triggerScheduleReminder(true);
        ApiResponseBuilder.success(
          res,
          result,
          `Đã phát nhắc lịch học hôm nay cho ${result.totalRecipients} lượt học sinh!`
        );
      } else {
        const result = await NotificationService.triggerTuitionReminder(true);
        ApiResponseBuilder.success(
          res,
          result,
          `Đã phát nhắc học phí cho ${result.totalRecipients} học sinh đang chờ đóng!`
        );
      }
    } catch (error) {
      next(error);
    }
  }
}
