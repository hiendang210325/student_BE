import mongoose from 'mongoose';
import { Schedule, IScheduleDocument, WeekdayCode } from '../models/schedule.model.js';
import { ClassRoom } from '../models/class.model.js';
import { Student } from '../models/student.model.js';
import { User } from '../models/user.model.js';
import { NotificationService } from './notification.service.js';
import { AppError } from '../utils/apiError.js';
import { APP_ROLES } from '../config/constants.js';

const WEEKDAY_ORDER: WeekdayCode[] = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const WEEKDAY_FULL_NAMES: Record<WeekdayCode, string> = {
  T2: 'Thứ 2',
  T3: 'Thứ 3',
  T4: 'Thứ 4',
  T5: 'Thứ 5',
  T6: 'Thứ 6',
  T7: 'Thứ 7',
  CN: 'Chủ Nhật',
};

const SWATCH_TEXT_COLORS: Record<string, string> = {
  '#c4ecf7': '#0E5470',
  '#f2cff0': '#7A1F7A',
  '#daddfb': '#3B3F9B',
  '#ffd1e3': '#9C1F4B',
  '#cfe3ff': '#1F4E79',
  '#ffc9d0': '#A3243B',
  '#ffe0eb': '#A61E4D',
  '#dcebfa': '#1F4E79',
  '#fbf6ea': '#8C5874',
  '#e6f4ea': '#137333',
  '#ffedd5': '#C2410C',
  '#f3e8ff': '#6B21A8',
};

const parseTimeToMinutes = (timeStr: string): number => {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
};

const formatLocalYMD = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const sortWeekdays = (days: WeekdayCode[]): WeekdayCode[] => {
  const unique = Array.from(new Set(days));
  return unique.sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b));
};

const formatWeekdaysSummary = (days: WeekdayCode[]): string => {
  const sorted = sortWeekdays(days);
  return sorted.map((d) => WEEKDAY_FULL_NAMES[d]).join(', ');
};

export class ScheduleService {
  /**
   * Đồng bộ chuỗi lịch học tổng hợp ngược về ClassRoom.schedule
   */
  static async syncClassRoomScheduleText(classId: string | mongoose.Types.ObjectId): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(String(classId))) return;
    const activeSchedules = await Schedule.find({
      classId,
      isActive: true,
    }).sort({ startTime: 1 });

    const summary =
      activeSchedules.length > 0
        ? activeSchedules
            .map((s) => `${formatWeekdaysSummary(s.weekdays)} (${s.startTime} - ${s.endTime})`)
            .join(' | ')
        : '';

    await ClassRoom.findByIdAndUpdate(classId, { schedule: summary });
  }

  /**
   * Kiểm tra xung đột khung giờ dạy giữa các lịch đang hoạt động
   */
  private static async checkTimeConflict(params: {
    weekdays: WeekdayCode[];
    startTime: string;
    endTime: string;
    startDate: string;
    excludeScheduleId?: string;
  }): Promise<void> {
    const startMin = parseTimeToMinutes(params.startTime);
    const endMin = parseTimeToMinutes(params.endTime);

    if (endMin <= startMin) {
      throw AppError.badRequest('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
    }

    if (endMin - startMin < 30) {
      throw AppError.badRequest('Mỗi buổi học phải kéo dài tối thiểu 30 phút.');
    }

    const filter: Record<string, unknown> = {
      isActive: true,
      weekdays: { $in: params.weekdays },
    };

    if (params.excludeScheduleId && mongoose.Types.ObjectId.isValid(params.excludeScheduleId)) {
      filter._id = { $ne: params.excludeScheduleId };
    }

    const candidates = await Schedule.find(filter).lean();

    for (const existing of candidates) {
      // Nếu lịch cũ đã có ngày kết thúc trước ngày bắt đầu của lịch mới thì không trùng
      if (existing.endDate && existing.endDate < params.startDate) {
        continue;
      }

      const existStart = parseTimeToMinutes(existing.startTime);
      const existEnd = parseTimeToMinutes(existing.endTime);

      // Kiểm tra giao nhau khoảng thời gian [startMin, endMin) và [existStart, existEnd)
      if (startMin < existEnd && endMin > existStart) {
        const overlappedDays = params.weekdays
          .filter((d) => existing.weekdays.includes(d))
          .map((d) => WEEKDAY_FULL_NAMES[d])
          .join(', ');

        throw AppError.conflict(
          `Trùng giờ với lớp "${existing.className}" (${overlappedDays} · ${existing.startTime}–${existing.endTime}).`
        );
      }
    }
  }

  /**
   * Lấy danh sách lịch học
   * - Admin: Lấy toàn bộ lịch (gồm cả lịch đang hoạt động và lịch cũ đã kết thúc để tra cứu lịch sử các tháng trước)
   * - Học sinh ('user'): Chỉ lấy lịch thuộc các lớp học sinh đang theo học
   */
  static async getSchedules(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }): Promise<IScheduleDocument[]> {
    const filter: Record<string, unknown> = {};

    if (requestUser && requestUser.role === APP_ROLES.USER) {
      let studentClasses: string[] = [];

      const userDoc = await User.findById(requestUser.userId).lean();
      const orConds: Record<string, unknown>[] = [];
      if (userDoc?.studentProfile) orConds.push({ _id: userDoc.studentProfile });
      if (requestUser.studentCode) orConds.push({ studentCode: requestUser.studentCode.toUpperCase() });
      if (userDoc?.studentCode) orConds.push({ studentCode: userDoc.studentCode.toUpperCase() });
      if (requestUser.email) orConds.push({ email: requestUser.email.toLowerCase() });

      if (orConds.length > 0) {
        const student = await Student.findOne({
          isDeleted: false,
          $or: orConds,
        }).lean();

        if (student) {
          studentClasses =
            student.classes && student.classes.length > 0
              ? student.classes
              : student.className
              ? [student.className]
              : [];
        }
      }

      if (studentClasses.length === 0) {
        return [];
      }

      filter.className = { $in: studentClasses };
    }

    return Schedule.find(filter).sort({ isActive: -1, className: 1, startTime: 1 });
  }

  /**
   * Tạo lịch dạy cố định hàng tuần mới
   */
  static async createSchedule(data: {
    classId: string;
    weekdays: WeekdayCode[];
    startTime: string;
    endTime: string;
    startDate: string;
    bgColor?: string;
    textColor?: string;
    note?: string;
  }): Promise<IScheduleDocument> {
    if (!mongoose.Types.ObjectId.isValid(data.classId)) {
      throw AppError.badRequest('Lớp học được chọn không hợp lệ.');
    }

    const cls = await ClassRoom.findById(data.classId);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học được chọn. Vui lòng tạo lớp ở mục Lớp học trước.');
    }

    const sortedDays = sortWeekdays(data.weekdays);

    await this.checkTimeConflict({
      weekdays: sortedDays,
      startTime: data.startTime,
      endTime: data.endTime,
      startDate: data.startDate,
    });

    const chosenBg = (data.bgColor || cls.colorTheme?.bg || '#CFE3FF').trim();
    const chosenText =
      data.textColor ||
      SWATCH_TEXT_COLORS[chosenBg.toLowerCase()] ||
      cls.colorTheme?.text ||
      '#1F4E79';

    const created = await Schedule.create({
      classId: cls._id,
      className: cls.name,
      roomNumber: cls.roomNumber || '',
      weekdays: sortedDays,
      startTime: data.startTime,
      endTime: data.endTime,
      startDate: data.startDate,
      endDate: null,
      isActive: true,
      bgColor: chosenBg,
      textColor: chosenText,
      cancelledDates: [],
      note: data.note || '',
    });

    await this.syncClassRoomScheduleText(cls._id);

    return created;
  }

  /**
   * Cập nhật lịch dạy cố định
   */
  static async updateSchedule(
    id: string,
    data: {
      classId?: string;
      weekdays?: WeekdayCode[];
      startTime?: string;
      endTime?: string;
      startDate?: string;
      bgColor?: string;
      textColor?: string;
      note?: string;
    }
  ): Promise<IScheduleDocument> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy lịch dạy cần sửa.');
    }

    const schedule = await Schedule.findById(id);
    if (!schedule) {
      throw AppError.notFound('Không tìm thấy lịch dạy cần sửa.');
    }

    const oldClassId = schedule.classId.toString();

    if (data.classId && data.classId !== oldClassId) {
      if (!mongoose.Types.ObjectId.isValid(data.classId)) {
        throw AppError.badRequest('Lớp học không hợp lệ.');
      }
      const nextCls = await ClassRoom.findById(data.classId);
      if (!nextCls) {
        throw AppError.notFound('Không tìm thấy lớp học được chọn.');
      }
      schedule.classId = nextCls._id as mongoose.Types.ObjectId;
      schedule.className = nextCls.name;
      schedule.roomNumber = nextCls.roomNumber || '';
    }

    const nextWeekdays = data.weekdays ? sortWeekdays(data.weekdays) : schedule.weekdays;
    const nextStartTime = data.startTime ?? schedule.startTime;
    const nextEndTime = data.endTime ?? schedule.endTime;
    const nextStartDate = data.startDate ?? schedule.startDate;

    await this.checkTimeConflict({
      weekdays: nextWeekdays,
      startTime: nextStartTime,
      endTime: nextEndTime,
      startDate: nextStartDate,
      excludeScheduleId: id,
    });

    schedule.weekdays = nextWeekdays;
    schedule.startTime = nextStartTime;
    schedule.endTime = nextEndTime;
    schedule.startDate = nextStartDate;

    if (data.bgColor) {
      schedule.bgColor = data.bgColor.trim();
      schedule.textColor =
        data.textColor ||
        SWATCH_TEXT_COLORS[data.bgColor.trim().toLowerCase()] ||
        schedule.textColor ||
        '#1F4E79';
    } else if (data.textColor) {
      schedule.textColor = data.textColor.trim();
    }

    if (data.note !== undefined) {
      schedule.note = data.note;
    }

    await schedule.save();

    await this.syncClassRoomScheduleText(schedule.classId);
    if (oldClassId !== schedule.classId.toString()) {
      await this.syncClassRoomScheduleText(oldClassId);
    }

    return schedule;
  }

  /**
   * Kết thúc / Xóa lịch dạy từ hôm nay trở đi:
   * - Nếu lịch đã bắt đầu trước hôm nay: đặt isActive = false và endDate = hôm qua để bảo toàn lịch sử tuần/tháng trước
   * - Nếu lịch mới tạo chưa diễn ra buổi nào trong quá khứ: xóa hẳn bản ghi
   */
  static async deleteSchedule(id: string): Promise<{ archived: boolean; className: string }> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy lịch dạy cần xóa.');
    }

    const schedule = await Schedule.findById(id);
    if (!schedule) {
      throw AppError.notFound('Không tìm thấy lịch dạy cần xóa.');
    }

    const classId = schedule.classId;
    const className = schedule.className;

    const now = new Date();
    const todayStr = formatLocalYMD(now);
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayStr = formatLocalYMD(yesterday);

    if (schedule.startDate < todayStr) {
      schedule.isActive = false;
      schedule.endDate = yesterdayStr;
      await schedule.save();
      await this.syncClassRoomScheduleText(classId);
      return { archived: true, className };
    } else {
      await Schedule.findByIdAndDelete(id);
      await this.syncClassRoomScheduleText(classId);
      return { archived: false, className };
    }
  }

  /**
   * Báo nghỉ hoặc mở lại riêng 1 buổi học lẻ theo ngày (YYYY-MM-DD) mà không mất lịch tuần cố định
   */
  static async toggleCancelSessionDate(
    id: string,
    date: string,
    cancelled: boolean
  ): Promise<IScheduleDocument> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy lịch dạy.');
    }

    const schedule = await Schedule.findById(id);
    if (!schedule) {
      throw AppError.notFound('Không tìm thấy lịch dạy.');
    }

    const currentSet = new Set(schedule.cancelledDates || []);
    if (cancelled) {
      currentSet.add(date);
    } else {
      currentSet.delete(date);
    }

    schedule.cancelledDates = Array.from(currentSet).sort();
    await schedule.save();

    if (cancelled) {
      await NotificationService.notifyClassSessionCancelled({
        className: schedule.className,
        dateYmd: date,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
      });
    }

    return schedule;
  }
}
