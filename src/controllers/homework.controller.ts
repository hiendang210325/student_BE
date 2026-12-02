import path from 'path';
import { Readable } from 'stream';
import { Request, Response, NextFunction } from 'express';
import { HomeworkService } from '../services/homework.service.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';
import { ENV } from '../config/env.js';
import { AppError } from '../utils/apiError.js';

export class HomeworkController {
  /**
   * GET /api/homeworks/cloud-file?url=...&download=1&name=...
   * Hiển thị inline PDF trong <iframe> hoặc tải tệp từ Cloudinary với đúng tên gốc tiếng Việt (chống SSRF chặt chẽ)
   */
  static async streamCloudFile(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl) {
        throw AppError.badRequest('Thiếu đường dẫn tệp cần truy cập.');
      }

      // Chống SSRF tuyệt đối: chỉ cho phép đúng origin Cloudinary của hệ thống
      const allowedPrefix = ENV.CLOUDINARY_CLOUD_NAME
        ? `https://res.cloudinary.com/${ENV.CLOUDINARY_CLOUD_NAME}/`
        : 'https://res.cloudinary.com/';

      if (!rawUrl.startsWith(allowedPrefix)) {
        throw AppError.forbidden('Đường dẫn tệp đám mây không hợp lệ.');
      }

      const upstream = await fetch(rawUrl);
      if (!upstream.ok || !upstream.body) {
        throw AppError.notFound('Không tìm thấy tệp trên dịch vụ lưu trữ đám mây.');
      }

      const isDownload = req.query.download === '1';
      const customName =
        typeof req.query.name === 'string' && req.query.name.trim()
          ? req.query.name.trim()
          : path.basename(new URL(rawUrl).pathname);

      const ext = path.extname(customName || rawUrl).toLowerCase();
      let contentType =
        upstream.headers.get('content-type') || 'application/octet-stream';
      if (ext === '.pdf') {
        contentType = 'application/pdf';
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');

      const encodedName = encodeURIComponent(customName);
      if (isDownload) {
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodedName}`
        );
      } else {
        res.setHeader(
          'Content-Disposition',
          `inline; filename*=UTF-8''${encodedName}`
        );
      }

      const nodeStream = Readable.fromWeb(upstream.body as any);
      nodeStream.on('error', (err) => next(err));
      nodeStream.pipe(res);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/homeworks
   * Admin lấy danh sách bài tập có lọc theo lớp & phân trang
   */
  static async getAdminHomeworks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await HomeworkService.getAdminHomeworks({
        className: typeof req.query.className === 'string' ? req.query.className : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 9,
      });
      ApiResponseBuilder.success(res, result, 'Lấy danh sách bài tập thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/homeworks/my
   * Học sinh lấy danh sách bài tập được giao cho lớp của mình
   */
  static async getMyHomeworks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await HomeworkService.getMyHomeworks(req.user);
      ApiResponseBuilder.success(res, result, 'Lấy danh sách bài tập của học sinh thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/homeworks
   * Admin giao bài tập mới (1 hoặc nhiều lớp, kèm file đính kèm)
   */
  static async createHomeworks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      const created = await HomeworkService.createHomeworks(req.body, files, req.user);
      const classList = created.map((c) => c.className).join(', ');
      ApiResponseBuilder.created(
        res,
        created,
        `Đã giao bài tập thành công cho ${classList}`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/homeworks/:id
   * Admin cập nhật bài tập đã giao
   */
  static async updateHomework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      const updated = await HomeworkService.updateHomework(req.params.id, req.body, files);
      ApiResponseBuilder.success(res, updated, 'Cập nhật bài tập thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/homeworks/:id
   * Admin xóa bài tập
   */
  static async deleteHomework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await HomeworkService.deleteHomework(req.params.id);
      ApiResponseBuilder.success(
        res,
        result,
        `Đã xóa bài tập "${result.title}" (${result.className})`
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/homeworks/:id/grading
   * Admin lấy dữ liệu chấm bài chi tiết của 1 bài tập
   */
  static async getHomeworkGradingDetail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const detail = await HomeworkService.getHomeworkGradingDetail(req.params.id);
      ApiResponseBuilder.success(res, detail, 'Lấy dữ liệu chấm bài thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/homeworks/:id/submissions/:studentId/grade
   * Admin chấm điểm & nhận xét bài nộp của học sinh
   */
  static async gradeSubmission(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await HomeworkService.gradeSubmission(
        req.params.id,
        req.params.studentId,
        req.body,
        req.user
      );
      ApiResponseBuilder.success(res, result, 'Đã lưu điểm và nhận xét thành công');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/homeworks/:id/submit
   * Học sinh nộp bài hoặc sửa bài nộp (ảnh chụp trang vở)
   */
  static async submitHomework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      const saved = await HomeworkService.submitHomework(
        req.params.id,
        req.body,
        files,
        req.user
      );
      ApiResponseBuilder.success(res, saved, 'Nộp bài làm thành công');
    } catch (error) {
      next(error);
    }
  }
}
