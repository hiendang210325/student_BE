import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import multer, { FileFilterCallback } from 'multer';
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/apiError.js';

// Trên Vercel ổ đĩa dự án chỉ đọc, chỉ được ghi vào thư mục tạm của hệ điều hành
const IS_SERVERLESS = Boolean(process.env.VERCEL);

export const UPLOADS_ROOT_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'uploads')
  : path.resolve(process.cwd(), 'uploads');
export const HOMEWORK_UPLOADS_DIR = path.join(UPLOADS_ROOT_DIR, 'homeworks');
export const AVATAR_UPLOADS_DIR = path.join(UPLOADS_ROOT_DIR, 'avatars');

const ensureDirSafe = (dir: string): void => {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (err) {
    // Không để lỗi tạo thư mục làm sập cả ứng dụng khi khởi động
    console.warn(`[Upload] Không thể tạo thư mục ${dir}:`, err);
  }
};

ensureDirSafe(HOMEWORK_UPLOADS_DIR);
ensureDirSafe(AVATAR_UPLOADS_DIR);

/**
 * Khôi phục tên tệp tiếng Việt UTF-8 từ chuỗi latin1 mặc định của Busboy/Multer
 */
export const decodeOriginalFilename = (rawName: string): string => {
  try {
    const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD')) {
      return decoded.normalize('NFC');
    }
  } catch {
    // Bỏ qua nếu không thể giải mã
  }
  return rawName.normalize('NFC');
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(HOMEWORK_UPLOADS_DIR)) {
      fs.mkdirSync(HOMEWORK_UPLOADS_DIR, { recursive: true });
    }
    cb(null, HOMEWORK_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const originalDecoded = decodeOriginalFilename(file.originalname);
    const ext = path.extname(originalDecoded).toLowerCase() || '';
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    cb(null, `hw-${uniqueSuffix}${ext}`);
  },
});

const ALLOWED_ATTACHMENT_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

const ALLOWED_SUBMISSION_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const attachmentFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const originalDecoded = decodeOriginalFilename(file.originalname);
  const ext = path.extname(originalDecoded).toLowerCase();
  if (!ALLOWED_ATTACHMENT_EXTS.has(ext)) {
    return cb(
      AppError.badRequest(
        `Định dạng tệp "${originalDecoded}" không được hỗ trợ. Chỉ nhận PDF, Word (DOC/DOCX), Excel (XLS/XLSX) và Ảnh (JPG/PNG/WEBP).`
      )
    );
  }
  cb(null, true);
};

const submissionImageFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const originalDecoded = decodeOriginalFilename(file.originalname);
  const ext = path.extname(originalDecoded).toLowerCase();
  if (!ALLOWED_SUBMISSION_IMAGE_EXTS.has(ext)) {
    return cb(
      AppError.badRequest(
        `Tệp "${originalDecoded}" không phải ảnh hợp lệ. Chỉ chấp nhận ảnh JPG, PNG hoặc WEBP.`
      )
    );
  }
  cb(null, true);
};

const rawUploadAttachments = multer({
  storage,
  fileFilter: attachmentFileFilter,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB mỗi file đề bài
    files: 10,
  },
}).array('files', 10);

const rawUploadSubmissionPhotos = multer({
  storage,
  fileFilter: submissionImageFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB mỗi ảnh vở bài làm
    files: 10,
  },
}).array('photos', 10);

export const uploadHomeworkAttachments = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  rawUploadAttachments(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(AppError.badRequest('Mỗi tệp đề bài không được vượt quá 20 MB.'));
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return next(AppError.badRequest('Tối đa 10 tệp đính kèm cho mỗi bài tập.'));
      }
      return next(AppError.badRequest(`Lỗi tải tệp lên: ${err.message}`));
    }
    return next(err);
  });
};

export const uploadSubmissionPhotos = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  rawUploadSubmissionPhotos(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(AppError.badRequest('Mỗi ảnh bài làm không được vượt quá 10 MB.'));
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return next(AppError.badRequest('Chỉ được tải lên tối đa 10 ảnh trang vở cho mỗi bài nộp.'));
      }
      return next(AppError.badRequest(`Lỗi tải ảnh lên: ${err.message}`));
    }
    return next(err);
  });
};

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(AVATAR_UPLOADS_DIR)) {
      fs.mkdirSync(AVATAR_UPLOADS_DIR, { recursive: true });
    }
    cb(null, AVATAR_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const originalDecoded = decodeOriginalFilename(file.originalname);
    const ext = path.extname(originalDecoded).toLowerCase() || '.jpg';
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    cb(null, `avatar-${uniqueSuffix}${ext}`);
  },
});

const rawUploadAvatar = multer({
  storage: avatarStorage,
  fileFilter: submissionImageFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB cho ảnh đại diện
    files: 1,
  },
}).single('avatar');

export const uploadProfileAvatar = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  rawUploadAvatar(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(AppError.badRequest('Ảnh đại diện không được vượt quá 5 MB.'));
      }
      return next(AppError.badRequest(`Lỗi tải ảnh đại diện: ${err.message}`));
    }
    return next(err);
  });
};
