import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';
import { AppError } from '../utils/apiError.js';
import { ENV } from '../config/env.js';
import { StorageService, DirectUploadPurpose } from '../services/storage.service.js';

const router = Router();

router.use(authenticate);

const signSchema = z.object({
  purpose: z.enum(['homework-attachment', 'submission', 'avatar']),
  files: z
    .array(
      z.object({
        name: z.string().min(1).max(255),
        size: z.number().int().positive(),
        type: z.string().optional(),
      })
    )
    .min(1)
    .max(10),
});

/**
 * POST /api/uploads/sign
 * Cấp chữ ký tải thẳng lên Cloudinary. Trả về enabled=false nếu chưa cấu hình Cloudinary để Frontend quay về tải qua Backend
 */
router.post(
  '/sign',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!StorageService.isCloudinaryEnabled()) {
        ApiResponseBuilder.success(res, { enabled: false }, 'Cloudinary chưa được cấu hình');
        return;
      }

      const body = signSchema.safeParse(req.body);
      if (!body.success) {
        throw AppError.badRequest('Thông tin tệp cần tải lên không hợp lệ.');
      }

      const { purpose, files } = body.data;
      const isAdmin = String(req.user?.role).toLowerCase() === APP_ROLES.ADMIN;

      // Phân quyền theo mục đích: chỉ Giáo viên đính kèm đề bài / đổi ảnh đại diện; chỉ Học sinh nộp ảnh bài làm
      if ((purpose === 'homework-attachment' || purpose === 'avatar') && !isAdmin) {
        throw AppError.forbidden('Bạn không có quyền tải loại tệp này.');
      }

      const uploads = StorageService.createDirectUploadSignatures(
        purpose as DirectUploadPurpose,
        files
      );

      ApiResponseBuilder.success(
        res,
        {
          enabled: true,
          cloudName: ENV.CLOUDINARY_CLOUD_NAME,
          apiKey: ENV.CLOUDINARY_API_KEY,
          uploads,
        },
        'Đã cấp chữ ký tải tệp'
      );
    } catch (error) {
      next(error);
    }
  }
);

export const uploadRoutes = router;
