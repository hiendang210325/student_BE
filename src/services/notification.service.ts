import mongoose from 'mongoose';
import {
  Notification,
  NotificationSetting,
  INotificationDocument,
  INotificationRelatedItem,
  NotificationCategory,
  INotificationSettingDocument,
} from '../models/notification.model.js';
import { Student, IStudentDocument } from '../models/student.model.js';
import { User } from '../models/user.model.js';
import { Schedule, WeekdayCode } from '../models/schedule.model.js';
import { TuitionRecord } from '../models/tuition.model.js';
import { MailService } from './mail.service.js';
import { AppError } from '../utils/apiError.js';

const JS_DAY_TO_CODE: Record<number, WeekdayCode> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

const WEEKDAY_VN: Record<WeekdayCode, string> = {
  T2: 'Thứ Hai',
  T3: 'Thứ Ba',
  T4: 'Thứ Tư',
  T5: 'Thứ Năm',
  T6: 'Thứ Sáu',
  T7: 'Thứ Bảy',
  CN: 'Chủ Nhật',
};

const formatLocalYMD = (d: Date): string => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const formatLocalHM = (d: Date): string => {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
};

const formatDateDMY = (ymd: string): string => {
  const parts = String(ymd || '').split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const formatCurrencyVND = (amount: number): string => {
  const rounded = Math.max(0, Math.round(amount || 0));
  return `${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đ`;
};

let schedulerTimer: NodeJS.Timeout | null = null;

export class NotificationService {
  /**
   * Lấy hoặc khởi tạo cấu hình Nhắc tự động mặc định trong MongoDB
   */
  static async getOrCreateSettings(): Promise<INotificationSettingDocument> {
    let doc = await NotificationSetting.findOne({ key: 'GLOBAL' });
    if (!doc) {
      doc = await NotificationSetting.create({
        key: 'GLOBAL',
        scheduleReminderOn: true,
        scheduleSendTime: '08:00',
        lastScheduleRunDate: '',
        tuitionReminderOn: true,
        tuitionSendTime: '08:00',
        tuitionMonthlyDay: 5,
        tuitionRepeatDays: 7,
        lastTuitionRunDate: '',
      });
    }
    return doc;
  }

  /**
   * Tính toán chuỗi "Lần gửi tiếp theo" thực tế cho 2 bộ Nhắc tự động
   */
  static async buildSettingsWithPreview() {
    const setting = await this.getOrCreateSettings();
    const now = new Date();
    const todayYmd = formatLocalYMD(now);
    const currentHm = formatLocalHM(now);

    // 1. Tính lần gửi tiếp theo của Nhắc lịch học
    const activeSchedules = await Schedule.find({ isActive: true })
      .sort({ startTime: 1 })
      .lean();

    let nextScheduleSummary = 'Chưa có lịch dạy cố định nào đang hoạt động';
    if (!setting.scheduleReminderOn) {
      nextScheduleSummary = 'Đang tắt tự động nhắc lịch học';
    } else if (activeSchedules.length > 0) {
      for (let offset = 0; offset < 14; offset++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const ymd = formatLocalYMD(d);
        if (
          offset === 0 &&
          (currentHm >= setting.scheduleSendTime ||
            setting.lastScheduleRunDate === todayYmd)
        ) {
          continue;
        }
        const dayCode = JS_DAY_TO_CODE[d.getDay()];
        const matchingClasses = Array.from(
          new Set(
            activeSchedules
              .filter(
                (s) =>
                  ymd >= s.startDate &&
                  (!s.endDate || ymd <= s.endDate) &&
                  !(s.cancelledDates || []).includes(ymd) &&
                  s.weekdays.includes(dayCode)
              )
              .map((s) => s.className)
          )
        );
        if (matchingClasses.length > 0) {
          nextScheduleSummary = `Lần gửi tiếp theo: ${WEEKDAY_VN[dayCode]}, ${formatDateDMY(
            ymd
          )} · ${setting.scheduleSendTime} · ${matchingClasses.join(', ')}`;
          break;
        }
      }
    }

    // 2. Tính lần gửi tiếp theo của Nhắc học phí
    const activeStudentIds = await Student.find({ isDeleted: false }).distinct('_id');
    const unpaidInvoiceCount = await TuitionRecord.countDocuments({
      studentId: { $in: activeStudentIds },
      status: 'UNPAID',
    });

    let nextTuitionSummary = '';
    if (!setting.tuitionReminderOn) {
      nextTuitionSummary = `Đang tắt tự động nhắc học phí (${unpaidInvoiceCount} phiếu chưa đóng)`;
    } else {
      for (let offset = 0; offset < 35; offset++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const ymd = formatLocalYMD(d);
        if (
          offset === 0 &&
          (currentHm >= setting.tuitionSendTime ||
            setting.lastTuitionRunDate === todayYmd)
        ) {
          continue;
        }
        const dom = d.getDate();
        const isTriggerDay =
          dom === setting.tuitionMonthlyDay ||
          (dom > setting.tuitionMonthlyDay &&
            (dom - setting.tuitionMonthlyDay) % setting.tuitionRepeatDays === 0);

        if (isTriggerDay) {
          const dayCode = JS_DAY_TO_CODE[d.getDay()];
          nextTuitionSummary = `Lần gửi tiếp theo: ${WEEKDAY_VN[dayCode]}, ${formatDateDMY(
            ymd
          )} · ${setting.tuitionSendTime} · ${unpaidInvoiceCount} phiếu chưa đóng`;
          break;
        }
      }
    }

    return {
      scheduleReminderOn: setting.scheduleReminderOn,
      scheduleSendTime: setting.scheduleSendTime,
      nextScheduleSummary,
      tuitionReminderOn: setting.tuitionReminderOn,
      tuitionSendTime: setting.tuitionSendTime,
      tuitionMonthlyDay: setting.tuitionMonthlyDay,
      tuitionRepeatDays: setting.tuitionRepeatDays,
      unpaidInvoiceCount,
      nextTuitionSummary,
    };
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

  // ==================== CÁC HOOK BẮN THÔNG BÁO TỰ ĐỘNG TỪ NGHIỆP VỤ ====================

  /**
   * Tự động gửi thông báo khi Giáo viên giao bài tập mới cho lớp
   */
  static async notifyHomeworkAssigned(params: {
    className: string;
    title: string;
    dueDate: string;
    dueTime: string;
    senderName?: string;
  }): Promise<void> {
    try {
      const students = await Student.find({
        isDeleted: false,
        classes: params.className,
      })
        .select('_id')
        .lean();

      if (students.length === 0) return;

      const dueText = `${params.dueTime}, ${formatDateDMY(params.dueDate)}`;
      await Notification.create({
        category: 'DOCUMENT',
        typeChipLabel: 'Bài tập',
        source: 'AUTO',
        title: `Bài tập mới: ${params.title}`,
        preview: `${params.className} · Hạn nộp ${dueText}.`,
        body: `${
          params.senderName || 'Chị Vân'
        } vừa giao bài tập mới cho ${params.className}: "${
          params.title
        }". Em mở trang Bài tập để đọc đề trực tiếp trên web và chụp ảnh vở bài làm nộp trước hạn ${dueText} nhé!`,
        senderName: params.senderName || 'Chị Vân',
        recipientsSummary: `${params.className} · ${students.length} học sinh`,
        targetClasses: [params.className],
        recipientStudentIds: students.map((s) => s._id),
        readByStudentIds: [],
        relatedBoxTitle: 'Bài tập liên quan',
        relatedItems: [
          { label: 'Lớp nhận bài', value: params.className },
          { label: 'Đề bài', value: params.title },
          { label: 'Hạn nộp', value: dueText },
          {
            label: 'Trạng thái',
            value: 'Mới giao',
            isStatusBadge: true,
            statusText: 'Mới giao',
            statusTone: 'pink',
          },
        ],
        primaryCtaLabel: 'Mở bài tập',
        targetPath: '/homework',
      });
    } catch (err) {
      console.error('[NotificationService] Lỗi tạo thông báo bài tập mới:', err);
    }
  }

  /**
   * Tự động gửi thông báo khi Giáo viên chấm điểm bài tập cho học sinh
   */
  static async notifyHomeworkGraded(params: {
    studentId: string | mongoose.Types.ObjectId;
    studentName: string;
    className: string;
    homeworkTitle: string;
    score: number;
    comment?: string;
    gradedByName?: string;
  }): Promise<void> {
    try {
      const scoreLabel = `${String(Math.round(params.score * 100) / 100).replace(
        '.',
        ','
      )}/10`;
      await Notification.create({
        category: 'DOCUMENT',
        typeChipLabel: 'Bài tập',
        source: 'AUTO',
        title: `Đã có điểm bài tập: ${params.homeworkTitle}`,
        preview: `Điểm số: ${scoreLabel} · ${params.className}.`,
        body: `Bài làm "${params.homeworkTitle}" của em vừa được ${
          params.gradedByName || 'Chị Vân'
        } chấm đạt ${scoreLabel}.${
          params.comment ? ` Nhận xét: "${params.comment}"` : ''
        }`,
        senderName: params.gradedByName || 'Chị Vân',
        recipientsSummary: `${params.studentName} · 1 học sinh`,
        targetClasses: [params.className],
        recipientStudentIds: [new mongoose.Types.ObjectId(String(params.studentId))],
        readByStudentIds: [],
        relatedBoxTitle: 'Kết quả chấm bài',
        relatedItems: [
          { label: 'Học sinh', value: params.studentName },
          { label: 'Lớp', value: params.className },
          { label: 'Bài tập', value: params.homeworkTitle },
          { label: 'Điểm đạt được', value: scoreLabel },
          {
            label: 'Trạng thái',
            value: 'Đã chấm',
            isStatusBadge: true,
            statusText: 'Đã chấm',
            statusTone: 'blue',
          },
        ],
        primaryCtaLabel: 'Xem điểm & lời phê',
        targetPath: '/homework',
      });
    } catch (err) {
      console.error('[NotificationService] Lỗi tạo thông báo chấm bài:', err);
    }
  }

  /**
   * Tự động gửi thông báo khi Giáo viên Duyệt hoặc Từ chối Đơn xin nghỉ
   */
  static async notifyLeaveReviewed(params: {
    studentId: string | mongoose.Types.ObjectId;
    studentName: string;
    className: string;
    leaveDate: string;
    status: 'APPROVED' | 'REJECTED';
    teacherNote?: string;
    reviewedByName?: string;
  }): Promise<void> {
    try {
      const isApproved = params.status === 'APPROVED';
      const dateLabel = formatDateDMY(params.leaveDate);
      await Notification.create({
        category: 'DOCUMENT',
        typeChipLabel: 'Đơn xin nghỉ',
        source: 'AUTO',
        title: isApproved
          ? `Đơn xin nghỉ ngày ${dateLabel} đã được duyệt`
          : `Đơn xin nghỉ ngày ${dateLabel} bị từ chối`,
        preview: `${params.className} · ${
          isApproved ? 'Đã duyệt nghỉ có phép' : 'Chưa được chấp thuận'
        }.`,
        body: `Đơn xin nghỉ buổi học ngày ${dateLabel} (${params.className}) của em đã được ${
          params.reviewedByName || 'Chị Vân'
        } ${isApproved ? 'duyệt' : 'phản hồi từ chối'}.${
          params.teacherNote ? ` Lời nhắn của cô: "${params.teacherNote}"` : ''
        }`,
        senderName: params.reviewedByName || 'Chị Vân',
        recipientsSummary: `${params.studentName} · 1 học sinh`,
        targetClasses: [params.className],
        recipientStudentIds: [new mongoose.Types.ObjectId(String(params.studentId))],
        readByStudentIds: [],
        relatedBoxTitle: 'Đơn xin nghỉ liên quan',
        relatedItems: [
          { label: 'Học sinh', value: params.studentName },
          { label: 'Lớp', value: params.className },
          { label: 'Ngày xin nghỉ', value: dateLabel },
          { label: 'Giáo viên xử lý', value: params.reviewedByName || 'Chị Vân' },
          {
            label: 'Trạng thái',
            value: isApproved ? 'Đã duyệt' : 'Từ chối',
            isStatusBadge: true,
            statusText: isApproved ? 'Đã duyệt' : 'Từ chối',
            statusTone: isApproved ? 'blue' : 'pink',
          },
        ],
        primaryCtaLabel: 'Mở đơn xin nghỉ',
        targetPath: '/leave-requests',
      });
    } catch (err) {
      console.error('[NotificationService] Lỗi tạo thông báo duyệt đơn nghỉ:', err);
    }
  }

  /**
   * Tự động gửi thông báo cho cả lớp khi Giáo viên báo nghỉ 1 buổi học lẻ trên Lịch học
   */
  static async notifyClassSessionCancelled(params: {
    className: string;
    dateYmd: string;
    startTime: string;
    endTime: string;
  }): Promise<void> {
    try {
      const students = await Student.find({
        isDeleted: false,
        classes: params.className,
      })
        .select('_id')
        .lean();

      if (students.length === 0) return;

      const dateLabel = formatDateDMY(params.dateYmd);
      await Notification.create({
        category: 'SCHEDULE',
        typeChipLabel: 'Lịch học',
        source: 'AUTO',
        title: `Thông báo nghỉ buổi học ${params.className} ngày ${dateLabel}`,
        preview: `Ca ${params.startTime}–${params.endTime} ngày ${dateLabel} tạm nghỉ.`,
        body: `Buổi học lớp ${params.className} (${params.startTime} – ${params.endTime}) ngày ${dateLabel} tạm nghỉ. Các em chú ý theo dõi lịch học bù và hoàn thành bài tập ở nhà nhé!`,
        senderName: 'Chị Vân',
        recipientsSummary: `${params.className} · ${students.length} học sinh`,
        targetClasses: [params.className],
        recipientStudentIds: students.map((s) => s._id),
        readByStudentIds: [],
        relatedBoxTitle: 'Buổi học liên quan',
        relatedItems: [
          { label: 'Lớp', value: params.className },
          { label: 'Ngày nghỉ', value: dateLabel },
          { label: 'Khung giờ', value: `${params.startTime} – ${params.endTime}` },
          {
            label: 'Trạng thái',
            value: 'Tạm nghỉ buổi lẻ',
            isStatusBadge: true,
            statusText: 'Nghỉ buổi học',
            statusTone: 'pink',
          },
        ],
        primaryCtaLabel: 'Xem lịch học',
        targetPath: '/schedule',
      });
    } catch (err) {
      console.error('[NotificationService] Lỗi thông báo nghỉ buổi học:', err);
    }
  }

  /**
   * Tự động gửi thông báo khi Giáo viên lập mới Phiếu học phí cho học sinh
   */
  static async notifyTuitionSlipCreated(params: {
    studentId: string | mongoose.Types.ObjectId;
    studentName: string;
    className: string;
    month: number;
    year: number;
    amount: number;
  }): Promise<void> {
    try {
      const monthLabel = `${String(params.month).padStart(2, '0')}/${params.year}`;
      const amountLabel = formatCurrencyVND(params.amount);

      await Notification.create({
        category: 'TUITION',
        typeChipLabel: 'Học phí',
        source: 'AUTO',
        title: `Phiếu học phí tháng ${monthLabel} (${params.className})`,
        preview: `Mức học phí tháng ${monthLabel}: ${amountLabel}.`,
        body: `Chào ${params.studentName}, phiếu học phí tháng ${monthLabel} của lớp ${params.className} đã được cập nhật với mức ${amountLabel}. Em và phụ huynh có thể mở trang Học phí để xem nhận xét và quét mã QR nhé.`,
        senderName: 'Chị Vân',
        recipientsSummary: `${params.studentName} · 1 học sinh`,
        targetClasses: [params.className],
        recipientStudentIds: [new mongoose.Types.ObjectId(String(params.studentId))],
        readByStudentIds: [],
        relatedBoxTitle: 'Phiếu học phí liên quan',
        relatedItems: [
          { label: 'Học sinh', value: params.studentName },
          { label: 'Lớp', value: params.className },
          { label: 'Kỳ học phí', value: `Tháng ${monthLabel}` },
          { label: 'Số tiền', value: amountLabel },
          {
            label: 'Trạng thái',
            value: 'Chờ đóng',
            isStatusBadge: true,
            statusText: 'Chờ đóng',
            statusTone: 'pink',
          },
        ],
        primaryCtaLabel: 'Mở phiếu học phí',
        targetPath: '/tuition',
      });
    } catch (err) {
      console.error('[NotificationService] Lỗi tạo thông báo học phí:', err);
    }
  }

  // ==================== BỘ PHÁT NHẮC TỰ ĐỘNG & PHÁT NHẮC TỨC THÌ ====================

  /**
   * Phát thông báo Nhắc lịch học hôm nay cho tất cả các lớp có buổi học trong ngày
   */
  static async triggerScheduleReminder(
    isManualTrigger: boolean
  ): Promise<{ sentBatches: number; totalRecipients: number }> {
    const now = new Date();
    const todayYmd = formatLocalYMD(now);
    const todayLabel = formatDateDMY(todayYmd);
    const dayCode = JS_DAY_TO_CODE[now.getDay()];

    const schedules = await Schedule.find({
      isActive: true,
      weekdays: dayCode,
    }).lean();

    const todaysActive = schedules.filter(
      (s) =>
        todayYmd >= s.startDate &&
        (!s.endDate || todayYmd <= s.endDate) &&
        !(s.cancelledDates || []).includes(todayYmd)
    );

    if (todaysActive.length === 0) {
      if (isManualTrigger) {
        throw AppError.badRequest(
          `Hôm nay (${WEEKDAY_VN[dayCode]}, ${todayLabel}) không có lớp nào có lịch học diễn ra.`
        );
      }
      return { sentBatches: 0, totalRecipients: 0 };
    }

    let sentBatches = 0;
    let totalRecipients = 0;

    for (const sch of todaysActive) {
      const students = await Student.find({
        isDeleted: false,
        classes: sch.className,
      })
        .select('_id')
        .lean();

      if (students.length === 0) continue;

      await Notification.create({
        category: 'SCHEDULE',
        typeChipLabel: 'Lịch học',
        source: 'AUTO',
        title: `Nhắc lịch học hôm nay — ${sch.className}`,
        preview: `Hôm nay có buổi học ${sch.className} từ ${sch.startTime} đến ${sch.endTime}.`,
        body: `Hôm nay (${WEEKDAY_VN[dayCode]}, ${todayLabel}) các em lớp ${
          sch.className
        } có buổi học từ ${sch.startTime} đến ${sch.endTime}${
          sch.roomNumber ? ` tại ${sch.roomNumber}` : ''
        }. Các em nhớ chuẩn bị vở ghi và bài tập đầy đủ trước khi đến lớp nhé!`,
        senderName: 'Chị Vân',
        recipientsSummary: `${sch.className} · ${students.length} học sinh`,
        targetClasses: [sch.className],
        recipientStudentIds: students.map((s) => s._id),
        readByStudentIds: [],
        relatedBoxTitle: 'Buổi học hôm nay',
        relatedItems: [
          { label: 'Lớp', value: sch.className },
          { label: 'Ngày học', value: todayLabel },
          { label: 'Khung giờ', value: `${sch.startTime} – ${sch.endTime}` },
          {
            label: 'Trạng thái',
            value: 'Sắp diễn ra',
            isStatusBadge: true,
            statusText: 'Sắp diễn ra',
            statusTone: 'blue',
          },
        ],
        primaryCtaLabel: 'Mở lịch học',
        targetPath: '/schedule',
      });

      sentBatches += 1;
      totalRecipients += students.length;
    }

    await NotificationSetting.updateOne(
      { key: 'GLOBAL' },
      { $set: { lastScheduleRunDate: todayYmd } },
      { upsert: true }
    );

    if (isManualTrigger && totalRecipients === 0) {
      throw AppError.badRequest(
        'Các lớp có lịch học hôm nay hiện chưa có học sinh nào trong danh sách.'
      );
    }

    return { sentBatches, totalRecipients };
  }

  /**
   * Phát thông báo Nhắc học phí cho toàn bộ học sinh đang có phiếu Chờ đóng (UNPAID)
   */
  static async triggerTuitionReminder(
    isManualTrigger: boolean
  ): Promise<{ totalRecipients: number }> {
    const todayYmd = formatLocalYMD(new Date());
    const activeStudents = await Student.find({ isDeleted: false })
      .select('_id fullName')
      .lean();
    const activeIds = activeStudents.map((s) => s._id);

    const unpaidRecords = await TuitionRecord.find({
      studentId: { $in: activeIds },
      status: 'UNPAID',
    }).lean();

    if (unpaidRecords.length === 0) {
      if (isManualTrigger) {
        throw AppError.badRequest(
          'Hiện tại không có phiếu học phí nào ở trạng thái Chờ đóng để gửi nhắc.'
        );
      }
      return { totalRecipients: 0 };
    }

    // Nhóm theo từng kỳ Tháng/Năm để thông báo rõ ràng
    const byPeriod = new Map<string, typeof unpaidRecords>();
    for (const rec of unpaidRecords) {
      const key = `${String(rec.month).padStart(2, '0')}/${rec.year}`;
      const arr = byPeriod.get(key) || [];
      arr.push(rec);
      byPeriod.set(key, arr);
    }

    let totalUniqueRecipients = 0;

    for (const [monthLabel, records] of byPeriod.entries()) {
      const uniqueStudentIds = Array.from(
        new Set(records.map((r) => String(r.studentId)))
      ).map((id) => new mongoose.Types.ObjectId(id));

      const classList = Array.from(new Set(records.map((r) => r.className)));

      await Notification.create({
        category: 'TUITION',
        typeChipLabel: 'Học phí',
        source: 'AUTO',
        title: `Nhắc hoàn tất học phí tháng ${monthLabel}`,
        preview: `Phiếu học phí tháng ${monthLabel} hiện đang chờ thanh toán.`,
        body: `Hệ thống gửi lời nhắc nhẹ tới các em đang có phiếu học phí tháng ${monthLabel} chưa hoàn tất. Em nhờ phụ huynh mở mục Học phí trên web để kiểm tra số tiền và quét mã QR thanh toán nhé. Nếu gia đình vừa chuyển khoản xong, em có thể bỏ qua thông báo này!`,
        senderName: 'Chị Vân',
        recipientsSummary: `${uniqueStudentIds.length} học sinh chưa đóng`,
        targetClasses: classList,
        recipientStudentIds: uniqueStudentIds,
        readByStudentIds: [],
        relatedBoxTitle: 'Kỳ học phí liên quan',
        relatedItems: [
          { label: 'Kỳ học phí', value: `Tháng ${monthLabel}` },
          { label: 'Các lớp', value: classList.join(', ') },
          {
            label: 'Trạng thái',
            value: 'Chờ đóng',
            isStatusBadge: true,
            statusText: 'Chưa đóng',
            statusTone: 'pink',
          },
        ],
        primaryCtaLabel: 'Mở phiếu học phí',
        targetPath: '/tuition',
      });

      totalUniqueRecipients += uniqueStudentIds.length;
    }

    await NotificationSetting.updateOne(
      { key: 'GLOBAL' },
      { $set: { lastTuitionRunDate: todayYmd } },
      { upsert: true }
    );

    return { totalRecipients: totalUniqueRecipients };
  }

  /**
   * Một lượt kiểm tra định kỳ: gửi Nhắc lịch học / Nhắc học phí nếu đã tới giờ và chưa gửi trong ngày.
   * Dùng chung cho bộ lập lịch 60 giây (Docker/VPS) và Vercel Cron (serverless)
   */
  static async runSchedulerTick(): Promise<{
    scheduleSent: boolean;
    tuitionSent: boolean;
  }> {
    const result = { scheduleSent: false, tuitionSent: false };
    const setting = await this.getOrCreateSettings();
    const now = new Date();
    const todayYmd = formatLocalYMD(now);
    const currentHm = formatLocalHM(now);
    const dom = now.getDate();

    if (
      setting.scheduleReminderOn &&
      currentHm >= setting.scheduleSendTime &&
      setting.lastScheduleRunDate !== todayYmd
    ) {
      await this.triggerScheduleReminder(false);
      result.scheduleSent = true;
    }

    const isTuitionDay =
      dom === setting.tuitionMonthlyDay ||
      (dom > setting.tuitionMonthlyDay &&
        (dom - setting.tuitionMonthlyDay) % setting.tuitionRepeatDays === 0);

    if (
      setting.tuitionReminderOn &&
      isTuitionDay &&
      currentHm >= setting.tuitionSendTime &&
      setting.lastTuitionRunDate !== todayYmd
    ) {
      await this.triggerTuitionReminder(false);
      result.tuitionSent = true;
    }

    return result;
  }

  /**
   * Khởi chạy bộ lập lịch kiểm tra mỗi 60 giây trên Backend (không dùng trên serverless — Vercel dùng Cron)
   */
  static startBackgroundScheduler(): void {
    if (schedulerTimer) return;

    const tick = async () => {
      try {
        await this.runSchedulerTick();
      } catch (err) {
        console.error('[NotificationScheduler] Lỗi kiểm tra định kỳ:', err);
      }
    };

    schedulerTimer = setInterval(tick, 60 * 1000);
    if (schedulerTimer.unref) {
      schedulerTimer.unref();
    }
  }

  // ==================== API QUẢN LÝ CỦA ADMIN ====================

  /**
   * 1. Admin lấy lịch sử thông báo (phân trang 8 dòng, lọc ALL / MANUAL / AUTO, kèm cấu hình Nhắc tự động)
   */
  static async getAdminNotifications(query: {
    source?: string;
    page?: number;
    limit?: number;
  }) {
    const rawPage = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(30, Math.max(1, Number(query.limit) || 8));

    const [sourceAgg, settingsPreview] = await Promise.all([
      Notification.aggregate([
        { $group: { _id: '$source', count: { $sum: 1 } } },
      ]),
      this.buildSettingsWithPreview(),
    ]);

    let manualCount = 0;
    let autoCount = 0;
    for (const row of sourceAgg) {
      if (row._id === 'MANUAL') manualCount = row.count;
      if (row._id === 'AUTO') autoCount = row.count;
    }
    const allCount = manualCount + autoCount;

    const filter: Record<string, unknown> = {};
    const normalizedSource = String(query.source || 'ALL').toUpperCase();
    if (normalizedSource === 'MANUAL' || normalizedSource === 'AUTO') {
      filter.source = normalizedSource;
    }

    const totalMatching =
      normalizedSource === 'MANUAL'
        ? manualCount
        : normalizedSource === 'AUTO'
        ? autoCount
        : allCount;

    const totalPages = Math.max(1, Math.ceil(totalMatching / limit));
    const safePage = Math.min(rawPage, totalPages);
    const skip = (safePage - 1) * limit;

    const docs = await Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const items = docs.map((doc) => {
      const json = doc.toJSON() as any;
      const totalCount = (doc.recipientStudentIds || []).length;
      const readSet = new Set(
        (doc.readByStudentIds || []).map((id) => id.toString())
      );
      const validReadCount = (doc.recipientStudentIds || []).filter((id) =>
        readSet.has(id.toString())
      ).length;

      return {
        ...json,
        readCount: validReadCount,
        totalCount,
      };
    });

    return {
      items,
      counts: {
        ALL: allCount,
        MANUAL: manualCount,
        AUTO: autoCount,
      },
      pagination: {
        total: totalMatching,
        page: safePage,
        limit,
        totalPages,
      },
      settings: settingsPreview,
    };
  }

  /**
   * 2. Admin xem chi tiết 1 thông báo kèm danh sách học sinh Đã đọc / Chưa đọc
   */
  static async getAdminNotificationDetail(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy thông báo yêu cầu.');
    }

    const doc = await Notification.findById(id);
    if (!doc) {
      throw AppError.notFound('Không tìm thấy thông báo yêu cầu.');
    }

    const students = await Student.find({
      _id: { $in: doc.recipientStudentIds || [] },
    })
      .select('_id studentCode fullName className classes')
      .sort({ fullName: 1 })
      .lean();

    const readSet = new Set(
      (doc.readByStudentIds || []).map((rid) => rid.toString())
    );

    const readStudents: Array<{
      id: string;
      studentCode: string;
      fullName: string;
      className: string;
    }> = [];
    const unreadStudents: Array<{
      id: string;
      studentCode: string;
      fullName: string;
      className: string;
    }> = [];

    for (const st of students) {
      const sid = String(st._id);
      const item = {
        id: sid,
        studentCode: st.studentCode,
        fullName: st.fullName,
        className: st.classes?.[0] || st.className || '',
      };
      if (readSet.has(sid)) {
        readStudents.push(item);
      } else {
        unreadStudents.push(item);
      }
    }

    return {
      notification: doc.toJSON(),
      readStudents,
      unreadStudents,
    };
  }

  /**
   * 3. Admin soạn và gửi thông báo thủ công (theo Lớp hoặc từng Học sinh lẻ, tùy chọn gửi kèm Email)
   */
  static async createManualNotification(
    payload: {
      composeType: 'GENERAL' | 'SCHEDULE' | 'TUITION';
      targetMode: 'CLASSES' | 'STUDENTS';
      classNames?: string[];
      studentIds?: string[];
      title: string;
      body: string;
      sendEmail?: boolean;
    },
    requestUser?: { userId: string }
  ): Promise<INotificationDocument> {
    let targetStudents: Array<{
      _id: mongoose.Types.ObjectId;
      fullName: string;
      email?: string;
      classes?: string[];
    }> = [];
    let recipientsSummary = '';
    let targetClasses: string[] = [];

    if (payload.targetMode === 'CLASSES') {
      const cleanClasses = Array.from(
        new Set((payload.classNames || []).map((c) => c.trim()).filter(Boolean))
      );
      if (cleanClasses.length === 0) {
        throw AppError.badRequest('Vui lòng chọn ít nhất một lớp học để gửi thông báo.');
      }

      targetClasses = cleanClasses;
      targetStudents = await Student.find({
        isDeleted: false,
        classes: { $in: cleanClasses },
      })
        .select('_id fullName email classes')
        .lean();

      if (targetStudents.length === 0) {
        throw AppError.badRequest(
          'Các lớp được chọn hiện chưa có học sinh nào đang theo học.'
        );
      }

      recipientsSummary = `${cleanClasses.join(', ')} · ${
        targetStudents.length
      } học sinh`;
    } else {
      const validIds = Array.from(
        new Set(
          (payload.studentIds || []).filter((id) =>
            mongoose.Types.ObjectId.isValid(id)
          )
        )
      );
      if (validIds.length === 0) {
        throw AppError.badRequest('Vui lòng chọn ít nhất một học sinh nhận thông báo.');
      }

      targetStudents = await Student.find({
        _id: { $in: validIds },
        isDeleted: false,
      })
        .select('_id fullName email classes')
        .lean();

      if (targetStudents.length === 0) {
        throw AppError.badRequest('Không tìm thấy học sinh hợp lệ để gửi thông báo.');
      }

      targetClasses = Array.from(
        new Set(targetStudents.flatMap((s) => s.classes || []).filter(Boolean))
      );

      recipientsSummary =
        targetStudents.length <= 2
          ? `${targetStudents.map((s) => s.fullName).join(', ')} · ${
              targetStudents.length
            } học sinh`
          : `${targetStudents[0].fullName} và ${
              targetStudents.length - 1
            } học sinh khác`;
    }

    let senderName = 'Chị Vân';
    if (requestUser?.userId && mongoose.Types.ObjectId.isValid(requestUser.userId)) {
      const adminDoc = await User.findById(requestUser.userId).select('fullName').lean();
      if (adminDoc?.fullName) {
        senderName = adminDoc.fullName;
      }
    }

    const categoryMap: Record<
      'GENERAL' | 'SCHEDULE' | 'TUITION',
      {
        category: NotificationCategory;
        chip: string;
        cta: string;
        path: string;
        boxTitle: string;
      }
    > = {
      GENERAL: {
        category: 'GENERAL',
        chip: 'Thông báo chung',
        cta: 'Xem lịch học',
        path: '/schedule',
        boxTitle: 'Thông tin thông báo',
      },
      SCHEDULE: {
        category: 'SCHEDULE',
        chip: 'Lịch học',
        cta: 'Mở lịch học',
        path: '/schedule',
        boxTitle: 'Lịch học liên quan',
      },
      TUITION: {
        category: 'TUITION',
        chip: 'Học phí',
        cta: 'Mở học phí',
        path: '/tuition',
        boxTitle: 'Học phí liên quan',
      },
    };

    const meta = categoryMap[payload.composeType || 'GENERAL'];
    const cleanTitle = payload.title.trim();
    const cleanBody = payload.body.trim();
    const preview =
      cleanBody.length > 90 ? `${cleanBody.slice(0, 87)}...` : cleanBody;

    const relatedItems: INotificationRelatedItem[] = [
      {
        label: 'Người gửi',
        value: senderName,
      },
      {
        label: 'Phạm vi nhận',
        value:
          targetClasses.length > 0 ? targetClasses.join(', ') : recipientsSummary,
      },
      {
        label: 'Phân loại',
        value: meta.chip,
      },
      {
        label: 'Trạng thái',
        value: 'Đã phát thông báo',
        isStatusBadge: true,
        statusText: 'Mới cập nhật',
        statusTone: meta.category === 'TUITION' ? 'pink' : 'blue',
      },
    ];

    let emailSentCount = 0;
    if (payload.sendEmail) {
      const studentsWithEmail = targetStudents.filter(
        (s) => s.email && s.email.trim().includes('@')
      );
      const emailResults = await Promise.all(
        studentsWithEmail.map((st) =>
          MailService.sendGeneralNotificationEmail({
            to: st.email!.trim(),
            studentName: st.fullName,
            title: cleanTitle,
            body: cleanBody,
            senderName,
            typeLabel: meta.chip,
          }).catch(() => false)
        )
      );
      emailSentCount = emailResults.filter(Boolean).length;
    }

    const created = await Notification.create({
      category: meta.category,
      typeChipLabel: meta.chip,
      source: 'MANUAL',
      title: cleanTitle,
      preview,
      body: cleanBody,
      senderName,
      recipientsSummary,
      targetClasses,
      recipientStudentIds: targetStudents.map((s) => s._id),
      readByStudentIds: [],
      relatedBoxTitle: meta.boxTitle,
      relatedItems,
      primaryCtaLabel: meta.cta,
      targetPath: meta.path,
      emailSentCount,
    });

    return created;
  }

  /**
   * 4. Admin xóa 1 thông báo khỏi lịch sử
   */
  static async deleteNotification(id: string): Promise<{ title: string }> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy thông báo cần xóa.');
    }

    const deleted = await Notification.findByIdAndDelete(id);
    if (!deleted) {
      throw AppError.notFound('Không tìm thấy thông báo cần xóa.');
    }

    return { title: deleted.title };
  }

  /**
   * 5. Admin cập nhật cấu hình Nhắc tự động
   */
  static async updateReminderSettings(payload: {
    scheduleReminderOn?: boolean;
    scheduleSendTime?: string;
    tuitionReminderOn?: boolean;
    tuitionSendTime?: string;
    tuitionMonthlyDay?: number;
    tuitionRepeatDays?: number;
  }) {
    const setting = await this.getOrCreateSettings();

    if (payload.scheduleReminderOn !== undefined) {
      setting.scheduleReminderOn = payload.scheduleReminderOn;
    }
    if (payload.scheduleSendTime !== undefined) {
      setting.scheduleSendTime = payload.scheduleSendTime;
    }
    if (payload.tuitionReminderOn !== undefined) {
      setting.tuitionReminderOn = payload.tuitionReminderOn;
    }
    if (payload.tuitionSendTime !== undefined) {
      setting.tuitionSendTime = payload.tuitionSendTime;
    }
    if (payload.tuitionMonthlyDay !== undefined) {
      setting.tuitionMonthlyDay = payload.tuitionMonthlyDay;
    }
    if (payload.tuitionRepeatDays !== undefined) {
      setting.tuitionRepeatDays = payload.tuitionRepeatDays;
    }

    await setting.save();
    return this.buildSettingsWithPreview();
  }

  // ==================== API PHÍA HỌC SINH ====================

  /**
   * 6. Học sinh lấy danh sách thông báo của mình kèm số lượng theo từng bộ lọc
   */
  static async getMyNotifications(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }) {
    const student = await this.resolveStudentProfile(requestUser);
    if (!student) {
      return {
        student: null,
        unreadCount: 0,
        counts: {
          ALL: 0,
          UNREAD: 0,
          SCHEDULE: 0,
          TUITION: 0,
          OTHER: 0,
        },
        items: [],
      };
    }

    const docs = await Notification.find({
      recipientStudentIds: student._id,
    })
      .sort({ createdAt: -1 })
      .limit(100);

    const sidStr = student._id.toString();

    let unreadCount = 0;
    let scheduleCount = 0;
    let tuitionCount = 0;
    let otherCount = 0;

    const items = docs.map((doc) => {
      const json = doc.toJSON() as any;
      const isRead = (doc.readByStudentIds || []).some(
        (rid) => rid.toString() === sidStr
      );
      const unread = !isRead;

      if (unread) unreadCount += 1;
      if (doc.category === 'SCHEDULE') scheduleCount += 1;
      else if (doc.category === 'TUITION') tuitionCount += 1;
      else otherCount += 1;

      return {
        id: json.id,
        category: doc.category,
        typeChipLabel: doc.typeChipLabel,
        source: doc.source,
        title: doc.title,
        preview: doc.preview || doc.body,
        body: doc.body,
        senderName: doc.senderName,
        unread,
        relatedBoxTitle: doc.relatedBoxTitle,
        relatedItems: doc.relatedItems || [],
        primaryCtaLabel: doc.primaryCtaLabel,
        targetPath: doc.targetPath,
        createdAt: doc.createdAt,
      };
    });

    return {
      student: {
        id: sidStr,
        studentCode: student.studentCode,
        fullName: student.fullName,
      },
      unreadCount,
      counts: {
        ALL: items.length,
        UNREAD: unreadCount,
        SCHEDULE: scheduleCount,
        TUITION: tuitionCount,
        OTHER: otherCount,
      },
      items,
    };
  }

  /**
   * 7. Học sinh đánh dấu Đã đọc / Chưa đọc cho 1 thông báo
   */
  static async setStudentNotificationReadState(
    notificationId: string,
    read: boolean,
    requestUser?: {
      userId: string;
      role: string;
      studentCode?: string | null;
      email?: string;
    }
  ): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(notificationId)) {
      throw AppError.notFound('Không tìm thấy thông báo.');
    }

    const student = await this.resolveStudentProfile(requestUser);
    if (!student) return;

    if (read) {
      await Notification.updateOne(
        { _id: notificationId, recipientStudentIds: student._id },
        { $addToSet: { readByStudentIds: student._id } }
      );
    } else {
      await Notification.updateOne(
        { _id: notificationId, recipientStudentIds: student._id },
        { $pull: { readByStudentIds: student._id } }
      );
    }
  }

  /**
   * 8. Học sinh đánh dấu tất cả thông báo là Đã đọc
   */
  static async markAllMyNotificationsRead(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }): Promise<void> {
    const student = await this.resolveStudentProfile(requestUser);
    if (!student) return;

    await Notification.updateMany(
      { recipientStudentIds: student._id },
      { $addToSet: { readByStudentIds: student._id } }
    );
  }
}
