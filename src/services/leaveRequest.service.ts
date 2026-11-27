import mongoose from 'mongoose';
import {
  LeaveRequest,
  ILeaveRequestDocument,
  LeaveRequestStatus,
} from '../models/leaveRequest.model.js';
import { Student, IStudentDocument } from '../models/student.model.js';
import { User } from '../models/user.model.js';
import { ClassRoom } from '../models/class.model.js';
import { Schedule, WeekdayCode } from '../models/schedule.model.js';
import { Attendance } from '../models/attendance.model.js';
import { NotificationService } from './notification.service.js';
import { AppError } from '../utils/apiError.js';

const DATE_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DATE_DMY_REGEX = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

const JS_DAY_TO_CODE: Record<number, WeekdayCode> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

const WEEKDAY_LABELS: Record<WeekdayCode, string> = {
  T2: 'Thứ 2',
  T3: 'Thứ 3',
  T4: 'Thứ 4',
  T5: 'Thứ 5',
  T6: 'Thứ 6',
  T7: 'Thứ 7',
  CN: 'Chủ Nhật',
};

const formatLocalYMD = (d: Date): string => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const normalizeLeaveDateToYMD = (raw: string): string => {
  const trimmed = String(raw || '').trim();
  if (DATE_YMD_REGEX.test(trimmed)) {
    return trimmed;
  }
  const dmy = trimmed.match(DATE_DMY_REGEX);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }
  throw AppError.badRequest(
    'Ngày xin nghỉ không hợp lệ (định dạng YYYY-MM-DD hoặc DD/MM/YYYY).'
  );
};

export interface UpcomingSessionHint {
  date: string; // YYYY-MM-DD
  weekdayLabel: string;
  timeRange: string;
}

export class LeaveRequestService {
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
   * Tính danh sách tối đa 5 buổi học sắp tới (trong 28 ngày tới) cho từng lớp từ Lịch học thực tế
   */
  static async computeUpcomingSessionsByClass(
    classNames: string[]
  ): Promise<Record<string, UpcomingSessionHint[]>> {
    const result: Record<string, UpcomingSessionHint[]> = {};
    for (const cName of classNames) {
      result[cName] = [];
    }
    if (classNames.length === 0) return result;

    const schedules = await Schedule.find({
      isActive: true,
      className: { $in: classNames },
    })
      .sort({ startTime: 1 })
      .lean();

    if (schedules.length === 0) return result;

    const now = new Date();
    const baseToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    for (const cName of classNames) {
      const classSchedules = schedules.filter((s) => s.className === cName);
      if (classSchedules.length === 0) continue;

      const collected: UpcomingSessionHint[] = [];
      const seenDates = new Set<string>();

      for (let offset = 0; offset < 28 && collected.length < 5; offset++) {
        const d = new Date(baseToday);
        d.setDate(baseToday.getDate() + offset);
        const ymd = formatLocalYMD(d);
        const dayCode = JS_DAY_TO_CODE[d.getDay()];

        for (const sch of classSchedules) {
          if (ymd < sch.startDate) continue;
          if (sch.endDate && ymd > sch.endDate) continue;
          if ((sch.cancelledDates || []).includes(ymd)) continue;
          if (!sch.weekdays.includes(dayCode)) continue;

          if (!seenDates.has(ymd)) {
            seenDates.add(ymd);
            collected.push({
              date: ymd,
              weekdayLabel: WEEKDAY_LABELS[dayCode],
              timeRange: `${sch.startTime}–${sch.endTime}`,
            });
          }
        }
      }

      result[cName] = collected;
    }

    return result;
  }

  /**
   * 1. Học sinh lấy thông tin hồ sơ, gợi ý buổi học sắp tới & danh sách đơn đã gửi
   */
  static async getMyLeaveRequests(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }) {
    const student = await this.resolveStudentProfile(requestUser);
    if (!student) {
      return {
        student: null,
        upcomingSessionsByClass: {},
        items: [],
        counts: { total: 0, pending: 0, approved: 0, rejected: 0 },
      };
    }

    const studentClasses =
      student.classes && student.classes.length > 0
        ? student.classes.filter((c) => c && c !== 'Chưa xếp lớp')
        : student.className && student.className !== 'Chưa xếp lớp'
        ? [student.className]
        : [];

    const [items, upcomingSessionsByClass] = await Promise.all([
      LeaveRequest.find({ studentId: student._id }).sort({ createdAt: -1 }),
      this.computeUpcomingSessionsByClass(studentClasses),
    ]);

    const jsonItems = items.map((doc) => doc.toJSON());
    const pending = jsonItems.filter((i) => i.status === 'PENDING').length;
    const approved = jsonItems.filter((i) => i.status === 'APPROVED').length;
    const rejected = jsonItems.filter((i) => i.status === 'REJECTED').length;

    return {
      student: {
        id: student._id.toString(),
        studentCode: student.studentCode,
        fullName: student.fullName,
        classes: studentClasses,
      },
      upcomingSessionsByClass,
      items: jsonItems,
      counts: {
        total: jsonItems.length,
        pending,
        approved,
        rejected,
      },
    };
  }

  /**
   * 2. Học sinh gửi đơn xin nghỉ mới (chỉ từ hôm nay trở đi, chống gửi trùng lớp + ngày)
   */
  static async createLeaveRequest(
    payload: { className: string; leaveDate: string; reason: string },
    requestUser?: {
      userId: string;
      role: string;
      studentCode?: string | null;
      email?: string;
    }
  ): Promise<ILeaveRequestDocument> {
    const student = await this.resolveStudentProfile(requestUser);
    if (!student) {
      throw AppError.forbidden(
        'Tài khoản hiện tại chưa được liên kết với hồ sơ học sinh nào để gửi đơn.'
      );
    }

    const cleanClassName = payload.className.trim();
    const studentClasses =
      student.classes && student.classes.length > 0
        ? student.classes
        : student.className
        ? [student.className]
        : [];

    if (!studentClasses.includes(cleanClassName)) {
      throw AppError.badRequest('Em không thuộc lớp học đã chọn.');
    }

    const ymd = normalizeLeaveDateToYMD(payload.leaveDate);
    const todayYmd = formatLocalYMD(new Date());

    if (ymd < todayYmd) {
      throw AppError.badRequest(
        'Chỉ có thể gửi đơn xin nghỉ cho ngày hôm nay hoặc các ngày sắp tới.'
      );
    }

    const duplicate = await LeaveRequest.findOne({
      studentId: student._id,
      className: cleanClassName,
      leaveDate: ymd,
    }).lean();

    if (duplicate) {
      throw AppError.conflict(
        `Em đã gửi đơn xin nghỉ cho lớp "${cleanClassName}" vào ngày này rồi.`
      );
    }

    const cls = await ClassRoom.findOne({ name: cleanClassName }).select('_id').lean();

    const created = await LeaveRequest.create({
      studentId: student._id,
      studentCode: student.studentCode,
      studentName: student.fullName,
      classId: cls?._id || null,
      className: cleanClassName,
      leaveDate: ymd,
      reason: payload.reason.trim(),
      status: 'PENDING',
      teacherNote: '',
      reviewedAt: null,
      reviewedByName: null,
    });

    return created;
  }

  /**
   * 3. Học sinh rút lại đơn xin nghỉ khi đơn đang ở trạng thái Chờ duyệt (PENDING)
   */
  static async cancelMyLeaveRequest(
    id: string,
    requestUser?: {
      userId: string;
      role: string;
      studentCode?: string | null;
      email?: string;
    }
  ): Promise<{ leaveDate: string; className: string }> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy đơn xin nghỉ cần rút.');
    }

    const student = await this.resolveStudentProfile(requestUser);
    if (!student) {
      throw AppError.forbidden('Không xác định được hồ sơ học sinh.');
    }

    const doc = await LeaveRequest.findById(id);
    if (!doc || doc.studentId.toString() !== student._id.toString()) {
      throw AppError.notFound('Không tìm thấy đơn xin nghỉ của em.');
    }

    if (doc.status !== 'PENDING') {
      throw AppError.badRequest(
        'Đơn xin nghỉ đã được giáo viên xử lý nên không thể rút lại.'
      );
    }

    const leaveDate = doc.leaveDate;
    const className = doc.className;
    await LeaveRequest.findByIdAndDelete(doc._id);

    return { leaveDate, className };
  }

  /**
   * 4. Admin lấy danh sách đơn xin nghỉ (Chờ duyệt đứng đầu, lọc theo trạng thái & lớp, phân trang 12 ô)
   */
  static async getAdminLeaveRequests(query: {
    status?: string;
    className?: string;
    page?: number;
    limit?: number;
  }) {
    const rawPage = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(48, Math.max(1, Number(query.limit) || 12));

    const activeStudentIds = await Student.find({ isDeleted: false }).distinct('_id');

    const baseClassFilter: Record<string, unknown> = {
      studentId: { $in: activeStudentIds },
    };

    if (query.className && query.className !== 'all' && query.className !== 'ALL') {
      baseClassFilter.className = query.className.trim();
    }

    // Đếm theo từng trạng thái cho thanh Segmented Control
    const [statusAgg, globalPendingCount] = await Promise.all([
      LeaveRequest.aggregate([
        { $match: baseClassFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      LeaveRequest.countDocuments({
        studentId: { $in: activeStudentIds },
        status: 'PENDING',
      }),
    ]);

    const statusCountMap: Record<LeaveRequestStatus, number> = {
      PENDING: 0,
      APPROVED: 0,
      REJECTED: 0,
    };
    for (const row of statusAgg) {
      if (row._id in statusCountMap) {
        statusCountMap[row._id as LeaveRequestStatus] = row.count;
      }
    }
    const totalInClassFilter =
      statusCountMap.PENDING + statusCountMap.APPROVED + statusCountMap.REJECTED;

    const listMatch: Record<string, unknown> = { ...baseClassFilter };
    const normalizedStatus = String(query.status || 'ALL').toUpperCase();
    if (
      normalizedStatus === 'PENDING' ||
      normalizedStatus === 'APPROVED' ||
      normalizedStatus === 'REJECTED'
    ) {
      listMatch.status = normalizedStatus;
    }

    const totalMatching =
      normalizedStatus === 'ALL'
        ? totalInClassFilter
        : statusCountMap[normalizedStatus as LeaveRequestStatus] ?? 0;

    const totalPages = Math.max(1, Math.ceil(totalMatching / limit));
    const safePage = Math.min(rawPage, totalPages);
    const skip = (safePage - 1) * limit;

    // Đưa đơn PENDING lên đầu, sau đó sắp xếp mới nhất -> cũ nhất
    const rawDocs = await LeaveRequest.aggregate([
      { $match: listMatch },
      {
        $addFields: {
          sortPriority: {
            $cond: [{ $eq: ['$status', 'PENDING'] }, 0, 1],
          },
        },
      },
      { $sort: { sortPriority: 1, createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
    ]);

    const items = rawDocs.map((doc: any) => ({
      id: doc._id.toString(),
      studentId: doc.studentId ? doc.studentId.toString() : '',
      studentCode: doc.studentCode,
      studentName: doc.studentName,
      classId: doc.classId ? doc.classId.toString() : null,
      className: doc.className,
      leaveDate: doc.leaveDate,
      reason: doc.reason,
      status: doc.status as LeaveRequestStatus,
      teacherNote: doc.teacherNote || '',
      reviewedAt: doc.reviewedAt || null,
      reviewedByName: doc.reviewedByName || null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    }));

    return {
      items,
      globalPendingCount,
      counts: {
        ALL: totalInClassFilter,
        PENDING: statusCountMap.PENDING,
        APPROVED: statusCountMap.APPROVED,
        REJECTED: statusCountMap.REJECTED,
      },
      pagination: {
        total: totalMatching,
        page: safePage,
        limit,
        totalPages,
      },
    };
  }

  /**
   * 5. Admin duyệt hoặc từ chối đơn (hỗ trợ đổi lại quyết định, lưu lời nhắn, đồng bộ bỏ tích có mặt bên Điểm danh)
   */
  static async reviewLeaveRequest(
    id: string,
    payload: { status: 'APPROVED' | 'REJECTED'; teacherNote?: string },
    requestUser?: { userId: string }
  ): Promise<ILeaveRequestDocument> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy đơn xin nghỉ cần xử lý.');
    }

    const doc = await LeaveRequest.findById(id);
    if (!doc) {
      throw AppError.notFound('Không tìm thấy đơn xin nghỉ cần xử lý.');
    }

    let reviewedByName = 'Chị Vân';
    if (requestUser?.userId && mongoose.Types.ObjectId.isValid(requestUser.userId)) {
      const adminUser = await User.findById(requestUser.userId).select('fullName').lean();
      if (adminUser?.fullName) {
        reviewedByName = adminUser.fullName;
      }
    }

    doc.status = payload.status;
    doc.teacherNote = String(payload.teacherNote || '').trim();
    doc.reviewedAt = new Date();
    doc.reviewedByName = reviewedByName;
    await doc.save();

    // Nếu đơn được DUYỆT: tự động gỡ tích có mặt ở bản ghi Điểm danh của lớp ngày hôm đó (nếu lỡ điểm danh trước đó)
    if (payload.status === 'APPROVED') {
      const cls = doc.classId
        ? await ClassRoom.findById(doc.classId).select('_id').lean()
        : await ClassRoom.findOne({ name: doc.className }).select('_id').lean();

      if (cls?._id) {
        await Attendance.updateOne(
          { classId: cls._id, date: doc.leaveDate },
          { $pull: { presentStudentIds: doc.studentId } }
        );
      }
    }

    await NotificationService.notifyLeaveReviewed({
      studentId: doc.studentId,
      studentName: doc.studentName,
      className: doc.className,
      leaveDate: doc.leaveDate,
      status: payload.status,
      teacherNote: doc.teacherNote,
      reviewedByName,
    });

    return doc;
  }

  /**
   * 6. Admin xóa hẳn một đơn xin nghỉ cũ
   */
  static async deleteLeaveRequest(
    id: string
  ): Promise<{ studentName: string; leaveDate: string }> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy đơn xin nghỉ cần xóa.');
    }

    const doc = await LeaveRequest.findByIdAndDelete(id);
    if (!doc) {
      throw AppError.notFound('Không tìm thấy đơn xin nghỉ cần xóa.');
    }

    return { studentName: doc.studentName, leaveDate: doc.leaveDate };
  }
}
