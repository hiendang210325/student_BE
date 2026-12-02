import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { NotificationService } from '../services/notification.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';
import { AppError } from '../utils/apiError.js';
import { ENV } from '../config/env.js';

const router = Router();

const safeEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

/**
 * GET /api/cron/notifications
 * Được Vercel Cron (hoặc dịch vụ cron ngoài như cron-job.org) gọi định kỳ để gửi Nhắc lịch học / Nhắc học phí.
 * Xác thực bằng header "Authorization: Bearer <CRON_SECRET>" (Vercel tự gắn khi đặt biến môi trường CRON_SECRET)
 */
router.get(
  '/notifications',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!ENV.CRON_SECRET) {
        throw AppError.forbidden(
          'Chưa cấu hình CRON_SECRET nên endpoint nhắc tự động đang bị khóa.'
        );
      }

      const authHeader = String(req.headers.authorization || '');
      const provided = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';

      if (!provided || !safeEqual(provided, ENV.CRON_SECRET)) {
        throw AppError.unauthorized('Mã xác thực Cron không hợp lệ.');
      }

      const result = await NotificationService.runSchedulerTick();
      ApiResponseBuilder.success(res, result, 'Đã chạy kiểm tra nhắc tự động');
    } catch (error) {
      next(error);
    }
  }
);

export const cronRoutes = router;
