import { Student } from '../models/student.model.js';
import { ClassRoom } from '../models/class.model.js';
import { Schedule, WeekdayCode } from '../models/schedule.model.js';
import { Attendance } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { TuitionRecord } from '../models/tuition.model.js';
import { Notification } from '../models/notification.model.js';
import { Homework } from '../models/homework.model.js';
import { Submission } from '../models/submission.model.js';
import { LeaveRequestService } from './leaveRequest.service.js';
import { ClassService } from './class.service.js';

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
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export class DashboardService {
  /**
   * API siêu nhẹ trả về đúng các con số huy hiệu trên thanh Sidebar (< 5ms)
   */
  static async getSidebarBadges(
    requestUser?: {
      userId: string;
      role: string;
      studentCode?: string | null;
      email?: string;
    },
    viewRole?: string
  ) {
    const isStudentMode =
      requestUser?.role === 'user' || viewRole === 'student';

    if (!isStudentMode) {
      const adminPendingLeave = await LeaveRequest.countDocuments({
        status: 'PENDING',
      });
      return {
        mode: 'admin' as const,
        adminPendingLeave,
        studentPendingHomework: 0,
        studentPendingLeave: 0,
        studentUnpaidTuition: 0,
        studentUnreadNotif: 0,
      };
    }

    const student = await LeaveRequestService.resolveStudentProfile(requestUser);
    if (!student) {
      return {
        mode: 'student' as const,
        adminPendingLeave: 0,
        studentPendingHomework: 0,
        studentPendingLeave: 0,
        studentUnpaidTuition: 0,
        studentUnreadNotif: 0,
      };
    }

    const rawClasses =
      Array.isArray(student.classes) && student.classes.length > 0
        ? student.classes
        : student.className
        ? [student.className]
        : [];
    const enrolledClasses = Array.from(
      new Set(rawClasses.map((c) => c.trim()).filter((c) => c && c !== 'Chưa xếp lớp'))
    );

    const [hwIds, submittedHwIds, pendingLeave, unpaidTuition, unreadNotif] =
      await Promise.all([
        enrolledClasses.length > 0
          ? Homework.find({ className: { $in: enrolledClasses } })
              .select('_id')
              .lean()
          : Promise.resolve([]),
        Submission.distinct('homeworkId', { studentId: student._id }),
        LeaveRequest.countDocuments({
          studentId: student._id,
          status: 'PENDING',
        }),
        TuitionRecord.countDocuments({
          studentId: student._id,
          status: 'UNPAID',
          amount: { $gt: 0 },
        }),
        Notification.countDocuments({
          recipientStudentIds: student._id,
          readByStudentIds: { $ne: student._id },
        }),
      ]);

    const submittedSet = new Set(submittedHwIds.map((id: any) => id.toString()));
    const unsubmittedCount = hwIds.filter(
      (hw) => !submittedSet.has(hw._id.toString())
    ).length;

    return {
      mode: 'student' as const,
      adminPendingLeave: 0,
      studentPendingHomework: unsubmittedCount,
      studentPendingLeave: pendingLeave,
      studentUnpaidTuition: unpaidTuition,
      studentUnreadNotif: unreadNotif,
    };
  }

  /**
   * Tổng quan thực tế cho Giáo viên (Admin)
   */
  static async getAdminOverview(queryMonth?: string) {
    const now = new Date();
    const todayStr = formatLocalYMD(now);
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const targetMonth =
      queryMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(queryMonth.trim())
        ? queryMonth.trim()
        : defaultMonth;

    const [yearNum, monthNum] = targetMonth.split('-').map(Number);
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const monthStart = `${targetMonth}-01`;
    const monthEnd = `${targetMonth}-${String(daysInMonth).padStart(2, '0')}`;

    // Tính phạm vi 7 ngày tới để gợi ý ca dạy sắp tới nếu hôm nay trống lịch
    const next7EndObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    const next7EndStr = formatLocalYMD(next7EndObj);

    const minAttDate = monthStart < todayStr ? monthStart : todayStr;
    const maxAttDate = monthEnd > next7EndStr ? monthEnd : next7EndStr;

    const [
      activeStudents,
      classes,
      schedules,
      attendanceDocs,
      pendingLeaveCount,
      pendingLeaveDocs,
      pendingGradingCount,
      tuitionDocs,
      recentNotifDocs,
    ] = await Promise.all([
      Student.find({ isDeleted: false }).select('_id fullName status classes').lean(),
      ClassRoom.find().sort({ grade: 1, name: 1 }).lean(),
      Schedule.find().sort({ startTime: 1 }).lean(),
      Attendance.find({
        date: { $gte: minAttDate, $lte: maxAttDate },
      }).lean(),
      LeaveRequest.countDocuments({ status: 'PENDING' }),
      LeaveRequest.find({ status: 'PENDING' })
        .sort({ leaveDate: 1, createdAt: -1 })
        .limit(6)
        .lean(),
      Submission.countDocuments({ status: 'pending' }),
      TuitionRecord.find({ year: yearNum, month: monthNum })
        .sort({ status: 1, amount: -1 })
        .lean(),
      Notification.find().sort({ createdAt: -1 }).limit(5).lean(),
    ]);

    const studyingCount = activeStudents.filter((s) => s.status === 'Đang học').length;
    const totalStudentCount = activeStudents.length;

    // Đếm sĩ số thực tế cho từng lớp
    const classStudentCountMap = new Map<string, number>();
    for (const s of activeStudents) {
      for (const cName of s.classes || []) {
        classStudentCountMap.set(cName, (classStudentCountMap.get(cName) || 0) + 1);
      }
    }

    const classById = new Map<string, any>();
    const classByName = new Map<string, any>();
    for (const c of classes) {
      classById.set(c._id.toString(), c);
      classByName.set(c.name, c);
    }

    // Map điểm danh theo `${classId}__${date}`
    const attendanceMap = new Map<string, { presentCount: number; isMarked: boolean }>();
    for (const att of attendanceDocs) {
      const presentCount = Array.isArray(att.presentStudentIds)
        ? att.presentStudentIds.length
        : 0;
      attendanceMap.set(`${att.classId.toString()}__${att.date}`, {
        presentCount,
        isMarked: presentCount > 0,
      });
    }

    const buildSessionsForDate = (dateStr: string) => {
      const [y, m, d] = dateStr.split('-').map(Number);
      const jsDay = new Date(y, m - 1, d).getDay();
      const weekdayCode = JS_DAY_TO_CODE[jsDay];

      const items: Array<{
        id: string;
        classId: string;
        className: string;
        roomNumber: string;
        teacherName: string;
        date: string;
        weekdayLabel: string;
        startTime: string;
        endTime: string;
        totalStudents: number;
        presentCount: number;
        isMarked: boolean;
        isCancelled: boolean;
      }> = [];

      for (const sch of schedules) {
        const cls = classById.get(sch.classId?.toString() || '') || classByName.get(sch.className);
        if (!cls) continue;
        // Với các ngày tương lai chỉ lấy lịch đang active
        if (dateStr > todayStr && !sch.isActive) continue;
        if (dateStr < sch.startDate) continue;
        if (sch.endDate && dateStr > sch.endDate) continue;
        if (!Array.isArray(sch.weekdays) || !sch.weekdays.includes(weekdayCode)) continue;

        const classIdStr = cls._id.toString();
        const exactId = `${classIdStr}__${dateStr}__${sch.startTime}`;
        if (items.some((i) => i.id === exactId)) continue;

        const isCancelled = Array.isArray(sch.cancelledDates)
          ? sch.cancelledDates.includes(dateStr)
          : false;
        const att = attendanceMap.get(`${classIdStr}__${dateStr}`);
        const totalStudents = classStudentCountMap.get(cls.name) || 0;

        items.push({
          id: exactId,
          classId: classIdStr,
          className: cls.name,
          roomNumber: sch.roomNumber || cls.roomNumber || 'P.201',
          teacherName: cls.homeroomTeacher || 'Chị Vân',
          date: dateStr,
          weekdayLabel: WEEKDAY_LABELS[weekdayCode],
          startTime: sch.startTime,
          endTime: sch.endTime,
          totalStudents,
          presentCount: att?.presentCount || 0,
          isMarked: Boolean(att?.isMarked),
          isCancelled,
        });
      }

      items.sort((a, b) => a.startTime.localeCompare(b.startTime));
      return items;
    };

    const todaySessionsAll = buildSessionsForDate(todayStr);
    const todayActiveSessions = todaySessionsAll.filter((s) => !s.isCancelled);
    const todayMarkedCount = todayActiveSessions.filter((s) => s.isMarked).length;

    // Gợi ý tối đa 5 buổi dạy sắp tới trong 7 ngày kế tiếp
    const upcomingSessions: ReturnType<typeof buildSessionsForDate> = [];
    for (let offset = 1; offset <= 7 && upcomingSessions.length < 5; offset++) {
      const dObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const dStr = formatLocalYMD(dObj);
      const dayItems = buildSessionsForDate(dStr).filter((s) => !s.isCancelled);
      for (const item of dayItems) {
        if (upcomingSessions.length < 5) {
          upcomingSessions.push(item);
        }
      }
    }

    // Dựng dữ liệu lịch tháng targetMonth
    const calendarDays: Record<
      string,
      Array<{
        id: string;
        classId: string;
        className: string;
        startTime: string;
        endTime: string;
        roomNumber: string;
        teacherName: string;
        totalStudents: number;
        presentCount: number;
        isMarked: boolean;
        isCancelled: boolean;
      }>
    > = {};

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${targetMonth}-${String(day).padStart(2, '0')}`;
      const daySessions = buildSessionsForDate(dateStr);
      if (daySessions.length > 0) {
        calendarDays[dateStr] = daySessions.map((s) => ({
          id: s.id,
          classId: s.classId,
          className: s.className,
          startTime: s.startTime,
          endTime: s.endTime,
          roomNumber: s.roomNumber,
          teacherName: s.teacherName,
          totalStudents: s.totalStudents,
          presentCount: s.presentCount,
          isMarked: s.isMarked,
          isCancelled: s.isCancelled,
        }));
      }
    }

    // Tổng hợp học phí tháng targetMonth
    let totalAmount = 0;
    let paidAmount = 0;
    let unpaidAmount = 0;
    let paidCount = 0;
    let unpaidCount = 0;

    const unpaidList: Array<{
      id: string;
      classId: string;
      className: string;
      studentName: string;
      studentCode: string;
      amount: number;
    }> = [];

    for (const rec of tuitionDocs) {
      const amt = rec.amount || 0;
      totalAmount += amt;
      if (rec.status === 'PAID') {
        paidAmount += amt;
        paidCount += 1;
      } else {
        unpaidAmount += amt;
        unpaidCount += 1;
        if (unpaidList.length < 5 && amt > 0) {
          unpaidList.push({
            id: rec._id.toString(),
            classId: rec.classId.toString(),
            className: rec.className,
            studentName: rec.studentName,
            studentCode: rec.studentCode,
            amount: amt,
          });
        }
      }
    }

    const collectionRate =
      totalAmount > 0 ? Math.round((paidAmount / totalAmount) * 1000) / 10 : null;

    const pendingLeaves = pendingLeaveDocs.map((lv) => ({
      id: lv._id.toString(),
      studentName: lv.studentName,
      studentCode: lv.studentCode,
      className: lv.className,
      leaveDate: lv.leaveDate,
      reason: lv.reason,
      createdAt: lv.createdAt,
    }));

    const recentNotifications = recentNotifDocs.map((n) => ({
      id: n._id.toString(),
      title: n.title,
      category: n.category,
      typeChipLabel: n.typeChipLabel,
      source: n.source,
      recipientsSummary: n.recipientsSummary,
      recipientCount: Array.isArray(n.recipientStudentIds) ? n.recipientStudentIds.length : 0,
      readCount: Array.isArray(n.readByStudentIds) ? n.readByStudentIds.length : 0,
      createdAt: n.createdAt,
    }));

    return {
      todayStr,
      month: targetMonth,
      stats: {
        studyingCount,
        totalStudentCount,
        totalClassCount: classes.length,
        todaySessionsCount: todayActiveSessions.length,
        todayMarkedCount,
        pendingLeaveCount,
        pendingGradingCount,
        tuitionCollectionRate: collectionRate,
        unpaidRecordsCount: unpaidCount,
      },
      todaySessions: todaySessionsAll,
      upcomingSessions,
      pendingLeaves,
      tuitionSummary: {
        month: targetMonth,
        totalAmount,
        paidAmount,
        unpaidAmount,
        collectionRate,
        paidCount,
        unpaidCount,
        unpaidList,
      },
      calendarDays,
      recentNotifications,
    };
  }

  /**
   * Tổng quan cá nhân hóa cho Học sinh
   */
  static async getStudentOverview(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }) {
    const now = new Date();
    const todayStr = formatLocalYMD(now);
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const student = await LeaveRequestService.resolveStudentProfile(requestUser);
    if (!student) {
      return {
        student: null,
        todayStr,
        month: currentMonth,
        stats: {
          upcomingSessionsCount: 0,
          unsubmittedHomeworkCount: 0,
          overdueHomeworkCount: 0,
          attendanceRate: null as number | null,
          recordedSessionsCount: 0,
          presentSessionsCount: 0,
          gpa: null as number | null,
          unpaidTuitionAmount: 0,
          unpaidTuitionCount: 0,
          unreadNotificationCount: 0,
        },
        upcomingSessions: [],
        todoHomeworks: [],
        recentGradedHomeworks: [],
        tuitionSlips: [],
        recentNotifications: [],
      };
    }

    const rawClasses =
      Array.isArray(student.classes) && student.classes.length > 0
        ? student.classes
        : student.className
        ? [student.className]
        : [];
    const enrolledClasses = Array.from(
      new Set(rawClasses.map((c) => c.trim()).filter((c) => c && c !== 'Chưa xếp lớp'))
    );

    const next14EndObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14);
    const next14EndStr = formatLocalYMD(next14EndObj);

    const [
      myAttendanceRes,
      classDocs,
      schedules,
      upcomingLeaves,
      homeworks,
      submissions,
      tuitionDocs,
      notifDocs,
      unreadNotifCount,
    ] = await Promise.all([
      ClassService.getMyAttendance(requestUser, { month: currentMonth, className: 'all' }),
      enrolledClasses.length > 0
        ? ClassRoom.find({ name: { $in: enrolledClasses } }).lean()
        : Promise.resolve([]),
      enrolledClasses.length > 0
        ? Schedule.find({ isActive: true, className: { $in: enrolledClasses } })
            .sort({ startTime: 1 })
            .lean()
        : Promise.resolve([]),
      LeaveRequest.find({
        studentId: student._id,
        leaveDate: { $gte: todayStr, $lte: next14EndStr },
      })
        .sort({ createdAt: -1 })
        .lean(),
      enrolledClasses.length > 0
        ? Homework.find({ className: { $in: enrolledClasses } }).sort({ dueAt: 1 }).lean()
        : Promise.resolve([]),
      Submission.find({ studentId: student._id }).sort({ gradedAt: -1, submittedAt: -1 }).lean(),
      TuitionRecord.find({ studentId: student._id })
        .sort({ status: 1, year: -1, month: -1 })
        .lean(),
      Notification.find({ recipientStudentIds: student._id })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Notification.countDocuments({
        recipientStudentIds: student._id,
        readByStudentIds: { $ne: student._id },
      }),
    ]);

    const classByName = new Map<string, any>();
    for (const c of classDocs) {
      classByName.set(c.name, c);
    }

    const leaveMap = new Map<string, 'PENDING' | 'APPROVED' | 'REJECTED'>();
    const priority: Record<string, number> = { APPROVED: 3, PENDING: 2, REJECTED: 1 };
    for (const lv of upcomingLeaves) {
      const k = `${lv.className}__${lv.leaveDate}`;
      const curr = leaveMap.get(k);
      if (!curr || (priority[lv.status] || 0) > (priority[curr] || 0)) {
        leaveMap.set(k, lv.status);
      }
    }

    // Dựng danh sách buổi học từ hôm nay đến 14 ngày tới
    const upcomingSessions: Array<{
      id: string;
      className: string;
      roomNumber: string;
      teacherName: string;
      date: string;
      weekdayLabel: string;
      timeRange: string;
      isToday: boolean;
      isCancelled: boolean;
      leaveStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
    }> = [];

    for (let offset = 0; offset <= 14 && upcomingSessions.length < 6; offset++) {
      const dObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const dateStr = formatLocalYMD(dObj);
      const weekdayCode = JS_DAY_TO_CODE[dObj.getDay()];

      for (const sch of schedules) {
        if (dateStr < sch.startDate) continue;
        if (sch.endDate && dateStr > sch.endDate) continue;
        if (!Array.isArray(sch.weekdays) || !sch.weekdays.includes(weekdayCode)) continue;

        const isCancelled = Array.isArray(sch.cancelledDates)
          ? sch.cancelledDates.includes(dateStr)
          : false;
        const exactId = `${sch.className}__${dateStr}__${sch.startTime}`;
        if (upcomingSessions.some((u) => u.id === exactId)) continue;

        const cls = classByName.get(sch.className);
        upcomingSessions.push({
          id: exactId,
          className: sch.className,
          roomNumber: sch.roomNumber || cls?.roomNumber || 'P.201',
          teacherName: cls?.homeroomTeacher || 'Chị Vân',
          date: dateStr,
          weekdayLabel: WEEKDAY_LABELS[weekdayCode],
          timeRange: `${sch.startTime} - ${sch.endTime}`,
          isToday: dateStr === todayStr,
          isCancelled,
          leaveStatus: leaveMap.get(`${sch.className}__${dateStr}`) || null,
        });
      }
    }

    // Tổng hợp bài tập chưa nộp & điểm mới chấm
    const submissionByHwId = new Map<string, any>();
    for (const sub of submissions) {
      submissionByHwId.set(sub.homeworkId.toString(), sub);
    }

    const hwById = new Map<string, any>();
    for (const hw of homeworks) {
      hwById.set(hw._id.toString(), hw);
    }

    let unsubmittedHomeworkCount = 0;
    let overdueHomeworkCount = 0;
    const todoHomeworks: Array<{
      id: string;
      title: string;
      className: string;
      dueDate: string;
      dueTime: string;
      isOverdue: boolean;
    }> = [];

    for (const hw of homeworks) {
      const sub = submissionByHwId.get(hw._id.toString());
      if (!sub) {
        unsubmittedHomeworkCount += 1;
        const isOverdue = new Date(hw.dueAt).getTime() < now.getTime();
        if (isOverdue) overdueHomeworkCount += 1;
        if (todoHomeworks.length < 5) {
          todoHomeworks.push({
            id: hw._id.toString(),
            title: hw.title,
            className: hw.className,
            dueDate: hw.dueDate,
            dueTime: hw.dueTime,
            isOverdue,
          });
        }
      }
    }

    const gradedSubs = submissions.filter(
      (s) => s.status === 'graded' && typeof s.score === 'number'
    );
    const computedGpa =
      typeof student.gpa === 'number'
        ? Math.round(student.gpa * 10) / 10
        : gradedSubs.length > 0
        ? Math.round(
            (gradedSubs.reduce((acc, s) => acc + (s.score || 0), 0) / gradedSubs.length) * 10
          ) / 10
        : null;

    const recentGradedHomeworks = gradedSubs.slice(0, 3).map((sub) => {
      const hw = hwById.get(sub.homeworkId.toString());
      return {
        id: sub._id.toString(),
        homeworkId: sub.homeworkId.toString(),
        title: hw?.title || 'Bài tập đã chấm',
        className: hw?.className || '',
        score: sub.score ?? 0,
        comment: sub.comment || '',
        gradedAt: sub.gradedAt || sub.updatedAt,
      };
    });

    // Học phí của học sinh
    let unpaidTuitionAmount = 0;
    let unpaidTuitionCount = 0;
    for (const rec of tuitionDocs) {
      if (rec.status === 'UNPAID' && rec.amount > 0) {
        unpaidTuitionAmount += rec.amount;
        unpaidTuitionCount += 1;
      }
    }

    const tuitionSlips = tuitionDocs
      .filter((r) => r.amount > 0)
      .slice(0, 4)
      .map((r) => ({
        id: r._id.toString(),
        className: r.className,
        month: r.month,
        year: r.year,
        amount: r.amount,
        status: r.status,
        teacherComment: r.teacherComment || '',
      }));

    // Thông báo gần đây của học sinh
    const studentIdStr = student._id.toString();
    const recentNotifications = notifDocs.map((n) => {
      const isRead = Array.isArray(n.readByStudentIds)
        ? n.readByStudentIds.some((id: any) => id.toString() === studentIdStr)
        : false;
      return {
        id: n._id.toString(),
        title: n.title,
        preview: n.preview || n.body,
        category: n.category,
        typeChipLabel: n.typeChipLabel,
        isRead,
        targetPath: n.targetPath || '/',
        createdAt: n.createdAt,
      };
    });

    const activeUpcomingCount = upcomingSessions.filter((s) => !s.isCancelled).length;

    return {
      student: {
        id: studentIdStr,
        studentCode: student.studentCode,
        fullName: student.fullName,
        classes: enrolledClasses,
      },
      todayStr,
      month: currentMonth,
      stats: {
        upcomingSessionsCount: activeUpcomingCount,
        unsubmittedHomeworkCount,
        overdueHomeworkCount,
        attendanceRate: myAttendanceRes.stats.attendanceRate,
        recordedSessionsCount: myAttendanceRes.stats.recordedCount,
        presentSessionsCount: myAttendanceRes.stats.presentCount,
        gpa: computedGpa,
        unpaidTuitionAmount,
        unpaidTuitionCount,
        unreadNotificationCount: unreadNotifCount,
      },
      upcomingSessions,
      todoHomeworks,
      recentGradedHomeworks,
      tuitionSlips,
      recentNotifications,
    };
  }
}
