import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { ENV } from '../config/env.js';
import { AppError } from '../utils/apiError.js';

export type CloudResourceType = 'image' | 'raw';

export interface StoredFileResult {
  /**
   * Định danh lưu trữ:
   * - Nếu lưu Cloudinary: "cloudinary:<image|raw>:<full_public_id>"
   * - Nếu lưu ổ đĩa Local: "<filename>"
   */
  storedName: string;
  /**
   * URL truy cập tệp:
   * - Nếu lưu Cloudinary: "https://res.cloudinary.com/..."
   * - Nếu lưu ổ đĩa Local: "/uploads/<folder>/<filename>"
   */
  url: string;
  sizeBytes: number;
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const DOC_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx']);

// Gói Cloudinary miễn phí giới hạn 10 MB/tệp nên chặn sớm ngay từ bước cấp chữ ký
export const DIRECT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const DIRECT_UPLOAD_MAX_FILES = 10;

export type DirectUploadPurpose =
  | 'homework-attachment'
  | 'submission'
  | 'avatar';

export interface DirectUploadSignature {
  resourceType: CloudResourceType;
  folder: string;
  publicId: string;
  timestamp: number;
  signature: string;
}

export interface DirectUploadedFile {
  url: string;
  publicId: string;
  resourceType: CloudResourceType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storedName: string;
}

const signCloudinaryParams = (
  params: Record<string, string | number>,
  apiSecret: string
): string => {
  const serialized = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${serialized}${apiSecret}`, 'utf8')
    .digest('hex');
};

export class StorageService {
  /**
   * Kiểm tra hệ thống đã cấu hình Cloudinary hay chưa
   */
  static isCloudinaryEnabled(): boolean {
    return Boolean(
      ENV.CLOUDINARY_CLOUD_NAME &&
        ENV.CLOUDINARY_API_KEY &&
        ENV.CLOUDINARY_API_SECRET
    );
  }

  /**
   * Đẩy tệp từ Multer lên Cloudinary (nếu đã cấu hình), hoặc giữ nguyên trên ổ đĩa Local (cơ chế Hybrid)
   */
  static async persistMulterFile(
    file: Express.Multer.File,
    subFolder: 'homeworks' | 'avatars',
    originalDecodedName?: string
  ): Promise<StoredFileResult> {
    // Chế độ Local Disk khi chưa điền biến môi trường Cloudinary
    if (!this.isCloudinaryEnabled()) {
      return {
        storedName: file.filename,
        url: `/uploads/${subFolder}/${file.filename}`,
        sizeBytes: file.size || 0,
      };
    }

    // Chế độ Cloud CDN (Cloudinary): Đẩy lên Cloud rồi xóa ngay tệp tạm trên ổ đĩa Server
    const ext = path
      .extname(originalDecodedName || file.originalname || file.filename)
      .toLowerCase();
    const isImage = IMAGE_EXTENSIONS.has(ext);
    // Dùng 'raw' cho PDF/DOCX/XLSX để không bị chặn bởi chính sách khóa PDF mặc định của tài khoản Cloudinary mới
    const resourceType: CloudResourceType = isImage ? 'image' : 'raw';

    const cloudFolder = `${ENV.CLOUDINARY_FOLDER}/${subFolder}`;
    const baseId = path.basename(file.filename, path.extname(file.filename));
    // Với tài nguyên 'raw', giữ nguyên phần mở rộng (.pdf, .docx, .xlsx) trong public_id để tải về đúng định dạng
    const publicIdLeaf = resourceType === 'raw' ? `${baseId}${ext}` : baseId;
    const timestamp = Math.floor(Date.now() / 1000);

    const paramsToSign = {
      folder: cloudFolder,
      public_id: publicIdLeaf,
      timestamp,
    };

    const signature = signCloudinaryParams(
      paramsToSign,
      ENV.CLOUDINARY_API_SECRET
    );

    try {
      const fileBuffer = await fs.promises.readFile(file.path);
      const blob = new Blob([fileBuffer], {
        type: file.mimetype || 'application/octet-stream',
      });

      const formData = new FormData();
      formData.append('file', blob, file.filename);
      formData.append('api_key', ENV.CLOUDINARY_API_KEY);
      formData.append('timestamp', String(timestamp));
      formData.append('folder', cloudFolder);
      formData.append('public_id', publicIdLeaf);
      formData.append('signature', signature);

      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
        ENV.CLOUDINARY_CLOUD_NAME
      )}/${resourceType}/upload`;

      const response = await fetch(endpoint, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(
          `Cloudinary upload error (${response.status}): ${errBody}`
        );
      }

      const result = (await response.json()) as {
        secure_url: string;
        public_id: string;
        bytes?: number;
      };

      // Xóa tệp tạm trên đĩa máy chủ sau khi đã lưu an toàn lên Cloudinary
      if (file.path && fs.existsSync(file.path)) {
        await fs.promises.unlink(file.path).catch(() => {});
      }

      return {
        storedName: `cloudinary:${resourceType}:${result.public_id}`,
        url: result.secure_url,
        sizeBytes: result.bytes || file.size || 0,
      };
    } catch (err: any) {
      // Dọn tệp tạm nếu tải lên Cloud thất bại
      if (file.path && fs.existsSync(file.path)) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
      throw AppError.internal(
        `Không thể tải tệp lên dịch vụ lưu trữ đám mây: ${err?.message || 'Lỗi kết nối Cloudinary'}`
      );
    }
  }

  /**
   * Cấp chữ ký để trình duyệt tự tải tệp thẳng lên Cloudinary (không đi qua Backend nên không bị giới hạn 4,5 MB của Vercel)
   */
  static createDirectUploadSignatures(
    purpose: DirectUploadPurpose,
    files: Array<{ name: string; size: number; type?: string }>
  ): DirectUploadSignature[] {
    if (!this.isCloudinaryEnabled()) {
      throw AppError.badRequest('Hệ thống chưa cấu hình lưu trữ đám mây Cloudinary.');
    }
    if (!Array.isArray(files) || files.length === 0) {
      throw AppError.badRequest('Danh sách tệp cần tải lên đang trống.');
    }
    if (files.length > DIRECT_UPLOAD_MAX_FILES) {
      throw AppError.badRequest(`Chỉ được tải lên tối đa ${DIRECT_UPLOAD_MAX_FILES} tệp mỗi lần.`);
    }

    const subFolder = purpose === 'avatar' ? 'avatars' : 'homeworks';
    const folder = `${ENV.CLOUDINARY_FOLDER}/${subFolder}`;
    const imagesOnly = purpose === 'submission' || purpose === 'avatar';

    return files.map((f) => {
      const name = String(f?.name || '');
      const ext = path.extname(name).toLowerCase();
      const isImage = IMAGE_EXTENSIONS.has(ext);
      const isDoc = DOC_EXTENSIONS.has(ext);

      if (imagesOnly ? !isImage : !(isImage || isDoc)) {
        throw AppError.badRequest(
          imagesOnly
            ? `Tệp "${name}" không phải ảnh hợp lệ. Chỉ chấp nhận JPG, PNG hoặc WEBP.`
            : `Định dạng tệp "${name}" không được hỗ trợ. Chỉ nhận PDF, Word, Excel và ảnh JPG/PNG/WEBP.`
        );
      }

      const size = Number(f?.size) || 0;
      const limit = purpose === 'avatar' ? 5 * 1024 * 1024 : DIRECT_UPLOAD_MAX_BYTES;
      if (size <= 0 || size > limit) {
        throw AppError.badRequest(
          `Tệp "${name}" vượt quá dung lượng cho phép (tối đa ${Math.round(limit / 1024 / 1024)} MB).`
        );
      }

      const resourceType: CloudResourceType = isImage ? 'image' : 'raw';
      const prefix = purpose === 'avatar' ? 'avatar' : 'hw';
      const leafBase = `${prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      const publicId = resourceType === 'raw' ? `${leafBase}${ext}` : leafBase;
      const timestamp = Math.floor(Date.now() / 1000);

      const signature = signCloudinaryParams(
        { folder, public_id: publicId, timestamp },
        ENV.CLOUDINARY_API_SECRET
      );

      return { resourceType, folder, publicId, timestamp, signature };
    });
  }

  /**
   * Kiểm tra lại danh sách tệp mà trình duyệt báo đã tải lên Cloudinary (chống giả mạo URL / public_id của người khác)
   */
  static parseDirectUploads(
    raw: unknown,
    subFolder: 'homeworks' | 'avatars',
    options: { imagesOnly?: boolean } = {}
  ): DirectUploadedFile[] {
    if (raw === undefined || raw === null || raw === '') return [];

    let parsed: unknown = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw AppError.badRequest('Dữ liệu tệp đã tải lên không hợp lệ.');
      }
    }
    if (!Array.isArray(parsed)) {
      throw AppError.badRequest('Dữ liệu tệp đã tải lên không hợp lệ.');
    }
    if (parsed.length > DIRECT_UPLOAD_MAX_FILES) {
      throw AppError.badRequest(`Chỉ được đính kèm tối đa ${DIRECT_UPLOAD_MAX_FILES} tệp.`);
    }
    if (parsed.length > 0 && !this.isCloudinaryEnabled()) {
      throw AppError.badRequest('Hệ thống chưa cấu hình lưu trữ đám mây Cloudinary.');
    }

    const expectedFolder = `${ENV.CLOUDINARY_FOLDER}/${subFolder}/`;

    return parsed.map((item: any) => {
      const url = String(item?.url || '');
      const publicId = String(item?.publicId || '');
      const resourceType: CloudResourceType = item?.resourceType === 'raw' ? 'raw' : 'image';
      const originalName = String(item?.originalName || '').trim().slice(0, 255);

      const urlOk = url.startsWith(
        `https://res.cloudinary.com/${ENV.CLOUDINARY_CLOUD_NAME}/${resourceType}/upload/`
      );
      if (!urlOk || !publicId.startsWith(expectedFolder) || publicId.includes('..')) {
        throw AppError.badRequest('Tệp đính kèm không thuộc kho lưu trữ của hệ thống.');
      }
      if (options.imagesOnly && resourceType !== 'image') {
        throw AppError.badRequest('Chỉ chấp nhận tệp ảnh JPG, PNG hoặc WEBP.');
      }

      return {
        url,
        publicId,
        resourceType,
        originalName: originalName || path.basename(publicId),
        mimeType: String(item?.mimeType || 'application/octet-stream'),
        sizeBytes: Math.max(0, Number(item?.sizeBytes) || 0),
        storedName: `cloudinary:${resourceType}:${publicId}`,
      };
    });
  }

  /**
   * Xóa các tệp đã tải thẳng lên Cloudinary khi yêu cầu sau đó bị lỗi (tránh để lại tệp mồ côi)
   */
  static async cleanupDirectUploads(files: DirectUploadedFile[]): Promise<void> {
    if (!files || files.length === 0) return;
    await Promise.all(
      files.map((f) => this.destroyOnCloudinary(f.publicId, f.resourceType))
    );
  }

  /**
   * Xóa tệp trên Cloudinary hoặc trên ổ đĩa Local dựa vào định dạng storedName / url
   */
  static async deleteStoredFile(
    storedNameOrUrl: string,
    localDirPath: string
  ): Promise<void> {
    if (!storedNameOrUrl) return;

    // 1. Trường hợp bản ghi lưu theo chuẩn "cloudinary:<resourceType>:<publicId>"
    if (storedNameOrUrl.startsWith('cloudinary:')) {
      if (!this.isCloudinaryEnabled()) return;
      const parts = storedNameOrUrl.split(':');
      const resourceType = (parts[1] === 'raw' ? 'raw' : 'image') as CloudResourceType;
      const publicId = parts.slice(2).join(':');
      if (!publicId) return;

      await this.destroyOnCloudinary(publicId, resourceType);
      return;
    }

    // 2. Trường hợp truyền trực tiếp URL Cloudinary (ví dụ avatarUrl)
    if (
      storedNameOrUrl.startsWith('https://res.cloudinary.com/') &&
      this.isCloudinaryEnabled()
    ) {
      const parsed = this.extractPublicIdFromCloudinaryUrl(storedNameOrUrl);
      if (parsed) {
        await this.destroyOnCloudinary(parsed.publicId, parsed.resourceType);
      }
      return;
    }

    // 3. Trường hợp tệp lưu trên ổ đĩa Local
    const safeFilename = path.basename(storedNameOrUrl);
    const fullPath = path.join(localDirPath, safeFilename);
    if (fs.existsSync(fullPath)) {
      await fs.promises.unlink(fullPath).catch(() => {});
    }
  }

  private static extractPublicIdFromCloudinaryUrl(
    url: string
  ): { resourceType: CloudResourceType; publicId: string } | null {
    try {
      const match = url.match(
        /\/(image|raw)\/upload\/(?:v\d+\/)?(.+)$/
      );
      if (!match) return null;
      const resourceType = match[1] as CloudResourceType;
      let publicId = decodeURIComponent(match[2]);
      if (resourceType === 'image') {
        publicId = publicId.replace(/\.[^/.]+$/, '');
      }
      return { resourceType, publicId };
    } catch {
      return null;
    }
  }

  private static async destroyOnCloudinary(
    publicId: string,
    resourceType: CloudResourceType
  ): Promise<void> {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = signCloudinaryParams(
        { public_id: publicId, timestamp },
        ENV.CLOUDINARY_API_SECRET
      );

      const body = new URLSearchParams({
        public_id: publicId,
        api_key: ENV.CLOUDINARY_API_KEY,
        timestamp: String(timestamp),
        signature,
      });

      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
        ENV.CLOUDINARY_CLOUD_NAME
      )}/${resourceType}/destroy`;

      await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch {
      // Bỏ qua lỗi xóa tệp phụ để không làm gián đoạn thao tác của người dùng
    }
  }
}
