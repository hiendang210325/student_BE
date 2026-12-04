import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import {
  Homework,
  IHomeworkAttachment,
  IHomeworkDocument,
  HomeworkFileType,
} from '../models/homework.model.js';
import {
  Submission,
  ISubmissionPhoto,
} from '../models/submission.model.js';
import { ClassRoom } from '../models/class.model.js';
import { Student, IStudentDocument } from '../models/student.model.js';
import { User } from '../models/user.model.js';
import { NotificationService } from './notification.service.js';
import { StorageService, DirectUploadedFile } from './storage.service.js';
import { AppError } from '../utils/apiError.js';
import {
  HOMEWORK_UPLOADS_DIR,
  decodeOriginalFilename,
} from '../middlewares/upload.middleware.js';

const DATE_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DATE_DMY_REGEX = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const TIME_HM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

const normalizeDateToYMD = (rawDate: string): string => {
  const trimmed = String(rawDate || '').trim();
  if (DATE_YMD_REGEX.test(trimmed)) {
    return trimmed;
  }
  const dmyMatch = trimmed.match(DATE_DMY_REGEX);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }
  throw AppError.badRequest('Ngày hạn nộp không hợp lệ (định dạng YYYY-MM-DD hoặc DD/MM/YYYY).');
};

const normalizeTimeToHM = (rawTime?: string): string => {
  const trimmed = String(rawTime || '23:59').trim();
  if (!TIME_HM_REGEX.test(trimmed)) {
    throw AppError.badRequest('Giờ hạn nộp không hợp lệ (định dạng HH:mm, ví dụ 23:59).');
  }
  return trimmed;
};

const buildDueAtDate = (ymd: string, hm: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  const [hh, mm] = hm.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 59, 999);
  if (Number.isNaN(dt.getTime())) {
    throw AppError.badRequest('Thời điểm hạn nộp không hợp lệ.');
  }
  return dt;
};

const detectHomeworkFileType = (filename: string): HomeworkFileType => {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.pdf') return 'PDF';
  if (ext === '.doc' || ext === '.docx') return 'DOCX';
  if (ext === '.xls' || ext === '.xlsx') return 'XLSX';
  return 'IMAGE';
};

const directToAttachment = (f: DirectUploadedFile): IHomeworkAttachment => ({
  id: crypto.randomUUID(),
  originalName: f.originalName,
  storedName: f.storedName,
  url: f.url,
  mimeType: f.mimeType,
  sizeBytes: f.sizeBytes,
  fileType: detectHomeworkFileType(f.originalName),
});

const directToPhoto = (f: DirectUploadedFile): ISubmissionPhoto => ({
  id: crypto.randomUUID(),
  originalName: f.originalName,
  storedName: f.storedName,
  url: f.url,
  sizeBytes: f.sizeBytes,
});

const parseStringArrayField = (raw: unknown): string[] => {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean);
  }
  const str = String(raw).trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x).trim()).filter(Boolean);
      }
    } catch {
      // Bỏ qua nếu không phải JSON
    }
  }
  return str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

const getInitials = (fullName: string): string => {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'HS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export class HomeworkService {
  /**
   * Xóa tệp vật lý trên ổ đĩa chỉ khi không còn bản ghi Homework hoặc Submission nào tham chiếu tới
   */
  static async safeDeleteDiskFilesIfUnused(storedNames: string[]): Promise<void> {
    const uniqueNames = Array.from(new Set(storedNames.filter(Boolean)));
    if (uniqueNames.length === 0) return;

    await Promise.all(
      uniqueNames.map(async (storedName) => {
        try {
          const [usedInHomework, usedInSubmission] = await Promise.all([
            Homework.exists({ 'attachments.storedName': storedName }),
            Submission.exists({ 'photos.storedName': storedName }),
          ]);

          if (!usedInHomework && !usedInSubmission) {
            await StorageService.deleteStoredFile(
              storedName,
              HOMEWORK_UPLOADS_DIR
            );
          }
        } catch {
          // Bỏ qua lỗi xóa file lẻ để không chặn luồng chính
        }
      })
    );
  }

  /**
   * Xóa ngay các file vừa upload khi request gặp lỗi validate
   */
  static async cleanupUploadedMulterFiles(files?: Express.Multer.File[]): Promise<void> {
    if (!files || files.length === 0) return;
    await Promise.all(
      files.map(async (f) => {
        try {
          if (f.path && fs.existsSync(f.path)) {
            await fs.promises.unlink(f.path);
          }
        } catch {
          // Bỏ qua
        }
      })
    );
  }

  /**
   * Tự động tính lại Điểm trung bình (GPA) của 1 học sinh từ tất cả các bài tập đã chấm
   */
  static async recalculateStudentGpa(
    studentId: string | mongoose.Types.ObjectId
  ): Promise<number | undefined> {
    if (!mongoose.Types.ObjectId.isValid(String(studentId))) return undefined;

    const existingHomeworkIds = await Homework.distinct('_id');
    const gradedSubmissions = await Submission.find({
      studentId,
      homeworkId: { $in: existingHomeworkIds },
      status: 'graded',
      score: { $ne: null },
    })
      .select('score')
      .lean();

    const validScores = gradedSubmissions
      .map((s) => s.score)
      .filter((sc): sc is number => typeof sc === 'number' && !Number.isNaN(sc));

    if (validScores.length === 0) {
      await Student.findByIdAndUpdate(studentId, { $unset: { gpa: 1 } });
      return undefined;
    }

    const sum = validScores.reduce((acc, cur) => acc + cur, 0);
    const avg = Math.round((sum / validScores.length) * 100) / 100;

    await Student.findByIdAndUpdate(studentId, { $set: { gpa: avg } });
    return avg;
  }

  /**
   * Tính lại GPA hàng loạt cho nhiều học sinh (dùng khi xóa bài tập hoặc xóa lớp)
   */
  static async recalculateMultipleStudentsGpa(
    studentIds: Array<string | mongoose.Types.ObjectId>
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(studentIds.map((id) => String(id))));
    await Promise.all(uniqueIds.map((id) => this.recalculateStudentGpa(id)));
  }

  /**
   * Tìm hồ sơ Học sinh tương ứng với tài khoản đang đăng nhập
   */
  static async resolveStudentProfile(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }): Promise<IStudentDocument | null> {
    if (!requestUser) return null;

    const userDoc = await User.findById(requestUser.userId).lean();
    const orConds: Record<string, unknown>[] = [];
    if (userDoc?.studentProfile) orConds.push({ _id: userDoc.studentProfile });
    if (requestUser.studentCode) {
      orConds.push({ studentCode: requestUser.studentCode.toUpperCase() });
    }
    if (userDoc?.studentCode) {
      orConds.push({ studentCode: userDoc.studentCode.toUpperCase() });
    }
    if (requestUser.email) {
      orConds.push({ email: requestUser.email.toLowerCase() });
    }

    if (orConds.length === 0) return null;

    return Student.findOne({
      isDeleted: false,
      $or: orConds,
    });
  }

  /**
   * 1. Lấy danh sách bài tập cho Admin (có lọc theo lớp, phân trang clamping, tính động tiến độ nộp & chấm)
   */
  static async getAdminHomeworks(query: {
    className?: string;
    page?: number;
    limit?: number;
  }) {
    const rawPage = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 9));

    const filter: Record<string, unknown> = {};
    if (query.className && query.className !== 'all' && query.className !== 'Tất cả') {
      filter.className = query.className.trim();
    }

    // Dùng cùng tên lớp đã lưu trên bài tập để thống nhất với bộ lọc.
    const classTotals = await Homework.aggregate<{ _id: string; total: number }>([
      { $group: { _id: '$className', total: { $sum: 1 } } },
    ]);
    const homeworkCountsByClass = Object.fromEntries(
      classTotals.map(({ _id, total }) => [_id, total])
    );
    const totalAllHomeworks = classTotals.reduce((sum, { total }) => sum + total, 0);
    const totalFiltered =
      typeof filter.className === 'string'
        ? classTotals.find(({ _id }) => _id === filter.className)?.total ?? 0
        : totalAllHomeworks;

    const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
    const safePage = Math.min(rawPage, totalPages);
    const skip = (safePage - 1) * limit;

    const homeworks = await Homework.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    // Lấy danh sách học sinh đang hoạt động thuộc các lớp xuất hiện trong trang này
    const classNamesInPage = Array.from(new Set(homeworks.map((h) => h.className)));
    const homeworkIdsInPage = homeworks.map((h) => h._id);

    const [activeStudents, submissions] = await Promise.all([
      classNamesInPage.length > 0
        ? Student.find({
            isDeleted: false,
            classes: { $in: classNamesInPage },
          })
            .select('_id classes')
            .lean()
        : Promise.resolve([]),
      homeworkIdsInPage.length > 0
        ? Submission.find({
            homeworkId: { $in: homeworkIdsInPage },
          })
            .populate({ path: 'studentId', select: '_id isDeleted' })
            .select('homeworkId studentId status')
            .lean()
        : Promise.resolve([]),
    ]);

    const classStudentSetMap = new Map<string, Set<string>>();
    for (const clsName of classNamesInPage) {
      classStudentSetMap.set(clsName, new Set());
    }
    for (const st of activeStudents) {
      const sid = String(st._id);
      for (const cName of st.classes || []) {
        const set = classStudentSetMap.get(cName);
        if (set) set.add(sid);
      }
    }

    const submissionsByHw = new Map<
      string,
      Array<{ studentId: string; status: string }>
    >();
    for (const sub of submissions as any[]) {
      const stDoc = sub.studentId;
      if (!stDoc || stDoc.isDeleted) continue;
      const hwId = String(sub.homeworkId);
      const sid = String(stDoc._id || stDoc);
      const arr = submissionsByHw.get(hwId) || [];
      arr.push({ studentId: sid, status: sub.status });
      submissionsByHw.set(hwId, arr);
    }

    const items = homeworks.map((hw) => {
      const json = hw.toJSON() as any;
      const hwId = json.id || hw._id.toString();
      const classStudentSet = classStudentSetMap.get(hw.className) || new Set<string>();
      const hwSubs = submissionsByHw.get(hwId) || [];

      // Tập học sinh tính vào bài tập: học sinh hiện tại của lớp + học sinh đã có bài nộp
      const combinedStudentIds = new Set<string>(classStudentSet);
      for (const s of hwSubs) {
        combinedStudentIds.add(s.studentId);
      }

      const submittedCount = hwSubs.length;
      const gradedCount = hwSubs.filter((s) => s.status === 'graded').length;

      return {
        ...json,
        id: hwId,
        totalStudents: combinedStudentIds.size,
        submittedCount,
        gradedCount,
      };
    });

    return {
      items,
      totalAllHomeworks,
      homeworkCountsByClass,
      pagination: {
        total: totalFiltered,
        page: safePage,
        limit,
        totalPages,
      },
    };
  }

  /**
   * 2. Giao bài tập mới (hỗ trợ chọn 1 hoặc nhiều lớp cùng lúc, đính kèm nhiều file thật)
   */
  static async createHomeworks(
    body: {
      title?: string;
      classIds?: unknown;
      classId?: string;
      dueDate?: string;
      dueTime?: string;
      instructions?: string;
      cloudFiles?: unknown;
    },
    files: Express.Multer.File[] | undefined,
    requestUser?: { userId: string }
  ): Promise<IHomeworkDocument[]> {
    let directFiles: DirectUploadedFile[] = [];
    try {
      directFiles = StorageService.parseDirectUploads(body.cloudFiles, 'homeworks');
      if ((files || []).length + directFiles.length > 10) {
        throw AppError.badRequest('Tổng số tệp đề bài tối đa là 10 tệp.');
      }
      const title = String(body.title || '').trim();
      if (!title) {
        throw AppError.badRequest('Vui lòng nhập tiêu đề bài tập.');
      }

      let targetClassIds = parseStringArrayField(body.classIds);
      if (targetClassIds.length === 0 && body.classId) {
        targetClassIds = parseStringArrayField(body.classId);
      }
      targetClassIds = Array.from(new Set(targetClassIds));

      if (targetClassIds.length === 0) {
        throw AppError.badRequest('Vui lòng chọn ít nhất một lớp học để giao bài tập.');
      }

      const invalidId = targetClassIds.find((cid) => !mongoose.Types.ObjectId.isValid(cid));
      if (invalidId) {
        throw AppError.badRequest('Lớp học được chọn không hợp lệ.');
      }

      const dueDate = normalizeDateToYMD(String(body.dueDate || ''));
      const dueTime = normalizeTimeToHM(body.dueTime);
      const dueAt = buildDueAtDate(dueDate, dueTime);
      const instructions = String(body.instructions || '').trim();

      const classDocs = await ClassRoom.find({ _id: { $in: targetClassIds } });
      if (classDocs.length !== targetClassIds.length) {
        throw AppError.notFound('Một hoặc nhiều lớp học được chọn không còn tồn tại.');
      }

      let assignedByName = 'Chị Vân';
      if (requestUser?.userId && mongoose.Types.ObjectId.isValid(requestUser.userId)) {
        const adminUser = await User.findById(requestUser.userId).select('fullName').lean();
        if (adminUser?.fullName) {
          assignedByName = adminUser.fullName;
        }
      }

      const attachments: IHomeworkAttachment[] = await Promise.all(
        (files || []).map(async (file) => {
          const originalName = decodeOriginalFilename(file.originalname);
          const stored = await StorageService.persistMulterFile(
            file,
            'homeworks',
            originalName
          );
          return {
            id: crypto.randomUUID(),
            originalName,
            storedName: stored.storedName,
            url: stored.url,
            mimeType: file.mimetype || 'application/octet-stream',
            sizeBytes: stored.sizeBytes,
            fileType: detectHomeworkFileType(originalName),
          };
        })
      );

      attachments.push(...directFiles.map(directToAttachment));

      // Tạo bản ghi bài tập độc lập cho từng lớp được chọn để theo dõi tiến độ nộp/chấm riêng biệt
      const createdDocs = await Promise.all(
        classDocs.map((cls) =>
          Homework.create({
            title,
            classId: cls._id,
            className: cls.name,
            dueDate,
            dueTime,
            dueAt,
            instructions,
            attachments: attachments.map((att) => ({ ...att, id: crypto.randomUUID() })),
            assignedByName,
          })
        )
      );

      await Promise.all(
        createdDocs.map((hw) =>
          NotificationService.notifyHomeworkAssigned({
            className: hw.className,
            title: hw.title,
            dueDate: hw.dueDate,
            dueTime: hw.dueTime,
            senderName: assignedByName,
          })
        )
      );

      return createdDocs;
    } catch (err) {
      await this.cleanupUploadedMulterFiles(files);
      await StorageService.cleanupDirectUploads(directFiles);
      throw err;
    }
  }

  /**
   * 3. Cập nhật bài tập đã giao (thay đổi thông tin, giữ/xóa file cũ, thêm file mới)
   */
  static async updateHomework(
    id: string,
    body: {
      title?: string;
      classId?: string;
      dueDate?: string;
      dueTime?: string;
      instructions?: string;
      keptAttachmentIds?: unknown;
      cloudFiles?: unknown;
    },
    files: Express.Multer.File[] | undefined
  ): Promise<IHomeworkDocument> {
    let directFiles: DirectUploadedFile[] = [];
    try {
      directFiles = StorageService.parseDirectUploads(body.cloudFiles, 'homeworks');
      if (!mongoose.Types.ObjectId.isValid(id)) {
        throw AppError.notFound('Không tìm thấy bài tập cần chỉnh sửa.');
      }

      const homework = await Homework.findById(id);
      if (!homework) {
        throw AppError.notFound('Không tìm thấy bài tập cần chỉnh sửa.');
      }

      if (body.title !== undefined) {
        const nextTitle = String(body.title).trim();
        if (!nextTitle) {
          throw AppError.badRequest('Tiêu đề bài tập không được để trống.');
        }
        homework.title = nextTitle;
      }

      if (body.classId && body.classId !== homework.classId.toString()) {
        if (!mongoose.Types.ObjectId.isValid(body.classId)) {
          throw AppError.badRequest('Lớp học được chọn không hợp lệ.');
        }
        const nextClass = await ClassRoom.findById(body.classId);
        if (!nextClass) {
          throw AppError.notFound('Không tìm thấy lớp học được chọn.');
        }
        homework.classId = nextClass._id as mongoose.Types.ObjectId;
        homework.className = nextClass.name;
      }

      const nextDueDate =
        body.dueDate !== undefined ? normalizeDateToYMD(body.dueDate) : homework.dueDate;
      const nextDueTime =
        body.dueTime !== undefined ? normalizeTimeToHM(body.dueTime) : homework.dueTime;

      homework.dueDate = nextDueDate;
      homework.dueTime = nextDueTime;
      homework.dueAt = buildDueAtDate(nextDueDate, nextDueTime);

      if (body.instructions !== undefined) {
        homework.instructions = String(body.instructions).trim();
      }

      const oldAttachments = homework.attachments || [];
      let keptAttachments = oldAttachments;

      if (body.keptAttachmentIds !== undefined) {
        const keptSet = new Set(parseStringArrayField(body.keptAttachmentIds));
        keptAttachments = oldAttachments.filter((att) => keptSet.has(att.id));
      }

      const removedStoredNames = oldAttachments
        .filter((att) => !keptAttachments.some((k) => k.id === att.id))
        .map((att) => att.storedName);

      if (keptAttachments.length + (files || []).length + directFiles.length > 10) {
        throw AppError.badRequest('Tổng số tệp đề bài tối đa là 10 tệp.');
      }

      const newAttachments: IHomeworkAttachment[] = await Promise.all(
        (files || []).map(async (file) => {
          const originalName = decodeOriginalFilename(file.originalname);
          const stored = await StorageService.persistMulterFile(
            file,
            'homeworks',
            originalName
          );
          return {
            id: crypto.randomUUID(),
            originalName,
            storedName: stored.storedName,
            url: stored.url,
            mimeType: file.mimetype || 'application/octet-stream',
            sizeBytes: stored.sizeBytes,
            fileType: detectHomeworkFileType(originalName),
          };
        })
      );

      homework.attachments = [
        ...keptAttachments,
        ...newAttachments,
        ...directFiles.map(directToAttachment),
      ];
      await homework.save();

      // Dọn dẹp file cũ không còn dùng nữa
      await this.safeDeleteDiskFilesIfUnused(removedStoredNames);

      return homework;
    } catch (err) {
      await this.cleanupUploadedMulterFiles(files);
      await StorageService.cleanupDirectUploads(directFiles);
      throw err;
    }
  }

  /**
   * 4. Xóa bài tập (xóa các bài nộp kèm theo, dọn file rác trên ổ đĩa & tính lại Điểm TB cho học sinh)
   */
  static async deleteHomework(id: string): Promise<{ title: string; className: string }> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy bài tập cần xóa.');
    }

    const homework = await Homework.findById(id);
    if (!homework) {
      throw AppError.notFound('Không tìm thấy bài tập cần xóa.');
    }

    const submissions = await Submission.find({ homeworkId: homework._id }).lean();

    const affectedStudentIds = submissions
      .filter((s) => s.status === 'graded')
      .map((s) => s.studentId);

    const filesToCheck: string[] = [
      ...(homework.attachments || []).map((a) => a.storedName),
      ...submissions.flatMap((s) => (s.photos || []).map((p) => p.storedName)),
    ];

    const title = homework.title;
    const className = homework.className;

    await Promise.all([
      Submission.deleteMany({ homeworkId: homework._id }),
      Homework.findByIdAndDelete(homework._id),
    ]);

    await Promise.all([
      this.recalculateMultipleStudentsGpa(affectedStudentIds),
      this.safeDeleteDiskFilesIfUnused(filesToCheck),
    ]);

    return { title, className };
  }

  /**
   * Hỗ trợ xóa toàn bộ bài tập khi Admin xóa một Lớp học
   */
  static async deleteHomeworksByClassId(
    classId: string | mongoose.Types.ObjectId
  ): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(String(classId))) return;
    const homeworks = await Homework.find({ classId }).select('_id').lean();
    for (const hw of homeworks) {
      await this.deleteHomework(String(hw._id));
    }
  }

  /**
   * 5. Lấy chi tiết không gian Chấm bài cho Admin (bài tập + danh sách toàn bộ học sinh của lớp kèm bài nộp)
   */
  static async getHomeworkGradingDetail(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy bài tập yêu cầu.');
    }

    const homework = await Homework.findById(id);
    if (!homework) {
      throw AppError.notFound('Không tìm thấy bài tập yêu cầu.');
    }

    const [classStudents, submissions] = await Promise.all([
      Student.find({
        isDeleted: false,
        classes: homework.className,
      })
        .sort({ studentCode: 1, fullName: 1 })
        .lean(),
      Submission.find({ homeworkId: homework._id }).lean(),
    ]);

    const submissionMap = new Map<string, (typeof submissions)[number]>();
    for (const sub of submissions) {
      submissionMap.set(String(sub.studentId), sub);
    }

    // Bổ sung học sinh đã nộp bài nhưng sau đó chuyển lớp (nếu có) để không bao giờ thất lạc bài nộp
    const presentStudentIds = new Set(classStudents.map((s) => String(s._id)));
    const extraStudentIds = submissions
      .map((s) => String(s.studentId))
      .filter((sid) => !presentStudentIds.has(sid));

    let extraStudents: any[] = [];
    if (extraStudentIds.length > 0) {
      extraStudents = await Student.find({
        _id: { $in: extraStudentIds },
        isDeleted: false,
      }).lean();
    }

    const allStudents = [...classStudents, ...extraStudents];

    const studentItems = allStudents.map((st) => {
      const sid = String(st._id);
      const sub = submissionMap.get(sid);

      if (!sub) {
        return {
          studentId: sid,
          studentCode: st.studentCode,
          fullName: st.fullName,
          initials: getInitials(st.fullName),
          status: 'not_submitted' as const,
          isLate: false,
          submittedAt: null,
          photos: [],
          score: null,
          comment: '',
          gradedAt: null,
          gradedByName: null,
        };
      }

      return {
        studentId: sid,
        studentCode: st.studentCode,
        fullName: st.fullName,
        initials: getInitials(st.fullName),
        status: sub.status,
        isLate: Boolean(sub.isLate),
        submittedAt: sub.submittedAt,
        photos: sub.photos || [],
        score: typeof sub.score === 'number' ? sub.score : null,
        comment: sub.comment || '',
        gradedAt: sub.gradedAt || null,
        gradedByName: sub.gradedByName || null,
      };
    });

    const submittedCount = studentItems.filter((s) => s.status !== 'not_submitted').length;
    const gradedCount = studentItems.filter((s) => s.status === 'graded').length;
    const pendingCount = studentItems.filter((s) => s.status === 'pending').length;
    const notSubmittedCount = studentItems.filter((s) => s.status === 'not_submitted').length;

    return {
      homework: homework.toJSON(),
      students: studentItems,
      summary: {
        totalStudents: studentItems.length,
        submittedCount,
        gradedCount,
        pendingCount,
        notSubmittedCount,
      },
    };
  }

  /**
   * 6. Giáo viên chấm điểm hoặc cập nhật lại điểm & nhận xét -> Tự động đồng bộ Điểm TB (GPA) học sinh
   */
  static async gradeSubmission(
    homeworkId: string,
    studentId: string,
    payload: { score: number | string; comment?: string },
    requestUser?: { userId: string }
  ) {
    if (
      !mongoose.Types.ObjectId.isValid(homeworkId) ||
      !mongoose.Types.ObjectId.isValid(studentId)
    ) {
      throw AppError.badRequest('Thông tin bài tập hoặc học sinh không hợp lệ.');
    }

    const homework = await Homework.findById(homeworkId);
    if (!homework) {
      throw AppError.notFound('Không tìm thấy bài tập cần chấm.');
    }

    const submission = await Submission.findOne({ homeworkId, studentId });
    if (!submission) {
      throw AppError.badRequest('Học sinh này chưa nộp bài nên chưa thể chấm điểm.');
    }

    const normalizedScoreStr = String(payload.score).trim().replace(',', '.');
    const numericScore = Number(normalizedScoreStr);

    if (
      normalizedScoreStr === '' ||
      Number.isNaN(numericScore) ||
      numericScore < 0 ||
      numericScore > 10
    ) {
      throw AppError.badRequest('Điểm số không hợp lệ. Vui lòng nhập điểm từ 0 đến 10 (ví dụ: 8,5).');
    }

    const roundedScore = Math.round(numericScore * 100) / 100;
    const comment = String(payload.comment || '').trim();
    if (comment.length > 500) {
      throw AppError.badRequest('Nhận xét tối đa 500 ký tự.');
    }

    let gradedByName = 'Chị Vân';
    if (requestUser?.userId && mongoose.Types.ObjectId.isValid(requestUser.userId)) {
      const adminUser = await User.findById(requestUser.userId).select('fullName').lean();
      if (adminUser?.fullName) {
        gradedByName = adminUser.fullName;
      }
    }

    submission.score = roundedScore;
    submission.comment = comment;
    submission.status = 'graded';
    submission.gradedAt = new Date();
    submission.gradedByName = gradedByName;

    await submission.save();

    // Tự động tính lại Điểm TB tích lũy (GPA) trong hồ sơ học sinh
    const [updatedGpa, gradedStudent] = await Promise.all([
      this.recalculateStudentGpa(studentId),
      Student.findById(studentId).select('fullName').lean(),
    ]);

    if (gradedStudent) {
      await NotificationService.notifyHomeworkGraded({
        studentId,
        studentName: gradedStudent.fullName,
        className: homework.className,
        homeworkTitle: homework.title,
        score: roundedScore,
        comment,
        gradedByName,
      });
    }

    return {
      submission: submission.toJSON(),
      updatedStudentGpa: updatedGpa ?? null,
    };
  }

  /**
   * 7. Lấy danh sách bài tập của Học sinh đang đăng nhập kèm trạng thái nộp & điểm số
   */
  static async getMyHomeworks(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }) {
    const student = await this.resolveStudentProfile(requestUser);
    if (!student) {
      return {
        student: null,
        items: [],
      };
    }

    const studentClasses =
      student.classes && student.classes.length > 0
        ? student.classes.filter((c) => c && c !== 'Chưa xếp lớp')
        : student.className && student.className !== 'Chưa xếp lớp'
        ? [student.className]
        : [];

    if (studentClasses.length === 0) {
      return {
        student: {
          id: student._id.toString(),
          studentCode: student.studentCode,
          fullName: student.fullName,
          classes: [],
        },
        items: [],
      };
    }

    const homeworks = await Homework.find({
      className: { $in: studentClasses },
    }).sort({ createdAt: -1 });

    const hwIds = homeworks.map((h) => h._id);
    const mySubmissions =
      hwIds.length > 0
        ? await Submission.find({
            homeworkId: { $in: hwIds },
            studentId: student._id,
          }).lean()
        : [];

    const subMap = new Map<string, (typeof mySubmissions)[number]>();
    for (const s of mySubmissions) {
      subMap.set(String(s.homeworkId), s);
    }

    const items = homeworks.map((hw) => {
      const json = hw.toJSON() as any;
      const hwId = json.id || hw._id.toString();
      const sub = subMap.get(hwId);

      return {
        ...json,
        id: hwId,
        status: sub ? sub.status : ('not_submitted' as const),
        submission: sub
          ? {
              id: String(sub._id),
              photos: sub.photos || [],
              status: sub.status,
              isLate: Boolean(sub.isLate),
              submittedAt: sub.submittedAt,
              score: typeof sub.score === 'number' ? sub.score : null,
              comment: sub.comment || '',
              gradedAt: sub.gradedAt || null,
              gradedByName: sub.gradedByName || null,
            }
          : null,
      };
    });

    return {
      student: {
        id: student._id.toString(),
        studentCode: student.studentCode,
        fullName: student.fullName,
        classes: studentClasses,
      },
      items,
    };
  }

  /**
   * 8. Học sinh nộp bài hoặc sửa lại bài nộp (tối đa 10 ảnh, cho phép nộp muộn gắn nhãn isLate, khóa sửa khi đã chấm)
   */
  static async submitHomework(
    homeworkId: string,
    body: { keptPhotoIds?: unknown; cloudFiles?: unknown },
    files: Express.Multer.File[] | undefined,
    requestUser?: {
      userId: string;
      role: string;
      studentCode?: string | null;
      email?: string;
    }
  ) {
    let directFiles: DirectUploadedFile[] = [];
    try {
      directFiles = StorageService.parseDirectUploads(body.cloudFiles, 'homeworks', {
        imagesOnly: true,
      });
      if (!mongoose.Types.ObjectId.isValid(homeworkId)) {
        throw AppError.notFound('Không tìm thấy bài tập cần nộp.');
      }

      const student = await this.resolveStudentProfile(requestUser);
      if (!student) {
        throw AppError.forbidden(
          'Tài khoản hiện tại chưa được gắn với hồ sơ học sinh nào để nộp bài.'
        );
      }

      const homework = await Homework.findById(homeworkId);
      if (!homework) {
        throw AppError.notFound('Bài tập không còn tồn tại trên hệ thống.');
      }

      const studentClasses =
        student.classes && student.classes.length > 0
          ? student.classes
          : student.className
          ? [student.className]
          : [];

      if (!studentClasses.includes(homework.className)) {
        throw AppError.forbidden('Bạn không thuộc lớp được giao bài tập này.');
      }

      const existingSub = await Submission.findOne({
        homeworkId: homework._id,
        studentId: student._id,
      });

      if (existingSub && existingSub.status === 'graded') {
        throw AppError.badRequest('Bài làm đã được giáo viên chấm điểm nên không thể chỉnh sửa.');
      }

      const oldPhotos = existingSub?.photos || [];
      let keptPhotos = oldPhotos;

      if (body.keptPhotoIds !== undefined) {
        const keptSet = new Set(parseStringArrayField(body.keptPhotoIds));
        keptPhotos = oldPhotos.filter((p) => keptSet.has(p.id));
      } else if (!existingSub) {
        keptPhotos = [];
      }

      if (keptPhotos.length + (files || []).length + directFiles.length === 0) {
        throw AppError.badRequest('Vui lòng chọn ít nhất 1 ảnh chụp bài làm trước khi bấm Nộp bài.');
      }

      if (keptPhotos.length + (files || []).length + directFiles.length > 10) {
        throw AppError.badRequest('Chỉ được nộp tối đa 10 ảnh trang vở cho mỗi bài tập.');
      }

      const newPhotos: ISubmissionPhoto[] = await Promise.all(
        (files || []).map(async (file) => {
          const originalName = decodeOriginalFilename(file.originalname);
          const stored = await StorageService.persistMulterFile(
            file,
            'homeworks',
            originalName
          );
          return {
            id: crypto.randomUUID(),
            originalName,
            storedName: stored.storedName,
            url: stored.url,
            sizeBytes: stored.sizeBytes,
          };
        })
      );

      const finalPhotos = [...keptPhotos, ...newPhotos, ...directFiles.map(directToPhoto)];

      const removedStoredNames = oldPhotos
        .filter((p) => !keptPhotos.some((k) => k.id === p.id))
        .map((p) => p.storedName);

      const now = new Date();
      const isLate = now.getTime() > new Date(homework.dueAt).getTime();

      const saved = await Submission.findOneAndUpdate(
        { homeworkId: homework._id, studentId: student._id },
        {
          $set: {
            photos: finalPhotos,
            status: 'pending',
            isLate,
            submittedAt: now,
          },
        },
        { new: true, upsert: true }
      );

      await this.safeDeleteDiskFilesIfUnused(removedStoredNames);

      return saved.toJSON();
    } catch (err) {
      await this.cleanupUploadedMulterFiles(files);
      await StorageService.cleanupDirectUploads(directFiles);
      throw err;
    }
  }
}
