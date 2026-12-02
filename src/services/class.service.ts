import mongoose from 'mongoose';
import { ClassRoom } from '../models/class.model.js';
import { Student, IStudentDocument } from '../models/student.model.js';
import { Attendance } from '../models/attendance.model.js';
import { Schedule } from '../models/schedule.model.js';
import { Homework } from '../models/homework.model.js';
import { HomeworkService } from './homework.service.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveRequestService } from './leaveRequest.service.js';
import { TuitionRecord } from '../models/tuition.model.js';
import { AppError } from '../utils/apiError.js';
import { WeekdayCode } from '../models/schedule.model.js';

export interface ClassWithCount {
  id: string;
  name: string;
  grade: number;
  academicYear: string;
  homeroomTeacher: string;
  roomNumber: string;
  schedule?: string;
  maxCapacity?: number;
  description?: string;
  colorTheme?: {
    bg: string;
    border: string;
    text: string;
  };
  totalStudents: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClassDetailWithStudents extends ClassWithCount {
  students: IStudentDocument[];
}

export class ClassService {
  /**
   * Lấy danh sách tất cả các lớp học kèm tổng số học sinh thực tế được tính động
   */
  static async getClasses(): Promise<ClassWithCount[]> {
    const classes = await ClassRoom.find().sort({ grade: 1, name: 1 });

    // Tổng hợp sĩ số học sinh thực tế theo từng tên lớp học (chỉ tính học sinh chưa bị xóa mềm)
    const studentCounts = await Student.aggregate([
      { $match: { isDeleted: false } },
      { $unwind: '$classes' },
      { $group: { _id: '$classes', count: { $sum: 1 } } },
    ]);

    const countMap = new Map<string, number>();
    studentCounts.forEach((c) => countMap.set(c._id, c.count));

    return classes.map((cls) => {
      const clsJson = cls.toJSON() as any;
      return {
        ...clsJson,
        id: clsJson.id || cls._id.toString(),
        totalStudents: countMap.get(cls.name) || 0,
      } as ClassWithCount;
    });
  }

  /**
   * Tạo mới một lớp học
   */
  static async createClass(data: any): Promise<ClassWithCount> {
    const cleanName = data.name.trim();
    const existing = await ClassRoom.findOne({ name: cleanName });
    if (existing) {
      throw AppError.conflict(`Lớp học "${cleanName}" đã tồn tại trên hệ thống.`);
    }

    const created = await ClassRoom.create({
      ...data,
      name: cleanName,
    });

    const totalStudents = await Student.countDocuments({
      isDeleted: false,
      classes: cleanName,
    });

    const clsJson = created.toJSON() as any;
    return {
      ...clsJson,
      id: clsJson.id || created._id.toString(),
      totalStudents,
    };
  }

  /**
   * Lấy thông tin chi tiết lớp học theo ID kèm danh sách học sinh thực tế trong lớp
   */
  static async getClassById(id: string): Promise<ClassDetailWithStudents> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy lớp học yêu cầu.');
    }

    const cls = await ClassRoom.findById(id);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học yêu cầu.');
    }

    const students = await Student.find({
      isDeleted: false,
      classes: cls.name,
    }).sort({ studentCode: 1, fullName: 1 });

    const clsJson = cls.toJSON() as any;
    return {
      ...clsJson,
      id: clsJson.id || cls._id.toString(),
      totalStudents: students.length,
      students,
    };
  }

  /**
   * Cập nhật thông tin lớp học và tự động đồng bộ tên lớp sang toàn bộ hồ sơ học sinh nếu đổi tên
   */
  static async updateClass(id: string, data: any): Promise<ClassWithCount> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy lớp học cần cập nhật.');
    }

    const cls = await ClassRoom.findById(id);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học cần cập nhật.');
    }

    const oldName = cls.name;
    let nameChanged = false;

    if (data.name && data.name.trim() !== cls.name) {
      const newName = data.name.trim();
      const existing = await ClassRoom.findOne({ name: newName, _id: { $ne: id } });
      if (existing) {
        throw AppError.conflict(`Tên lớp học "${newName}" đã được sử dụng.`);
      }
      cls.name = newName;
      nameChanged = true;
    }

    if (data.grade !== undefined) cls.grade = Number(data.grade);
    if (data.academicYear !== undefined) cls.academicYear = data.academicYear;
    if (data.homeroomTeacher !== undefined) cls.homeroomTeacher = data.homeroomTeacher;
    if (data.roomNumber !== undefined) cls.roomNumber = data.roomNumber;
    if (data.schedule !== undefined) cls.schedule = data.schedule;
    if (data.maxCapacity !== undefined) cls.maxCapacity = Number(data.maxCapacity);
    if (data.colorTheme !== undefined) cls.colorTheme = data.colorTheme;
    if (data.description !== undefined) cls.description = data.description;

    await cls.save();

    // Nếu tên lớp hoặc phòng học thay đổi, đồng bộ sang lịch dạy và tất cả học sinh thuộc lớp cũ
    if (nameChanged || data.roomNumber !== undefined) {
      await Schedule.updateMany(
        { classId: cls._id },
        { $set: { className: cls.name, roomNumber: cls.roomNumber || '' } }
      );
    }

    if (nameChanged) {
      await Promise.all([
        Homework.updateMany({ classId: cls._id }, { $set: { className: cls.name } }),
        LeaveRequest.updateMany(
          { $or: [{ classId: cls._id }, { className: oldName }] },
          { $set: { classId: cls._id, className: cls.name } }
        ),
        TuitionRecord.updateMany({ classId: cls._id }, { $set: { className: cls.name } }),
      ]);

      const affectedStudents = await Student.find({
        $or: [{ classes: oldName }, { className: oldName }],
      });
      await Promise.all(
        affectedStudents.map(async (student) => {
          student.classes = student.classes.map((c) => (c === oldName ? cls.name : c));
          if (student.className === oldName) {
            student.className = cls.name;
          }
          await student.save();
        })
      );
    }

    const totalStudents = await Student.countDocuments({
      isDeleted: false,
      classes: cls.name,
    });

    const clsJson = cls.toJSON() as any;
    return {
      ...clsJson,
      id: clsJson.id || cls._id.toString(),
      totalStudents,
    };
  }

  /**
   * Xóa một lớp học khỏi hệ thống (gỡ tên lớp khỏi hồ sơ học sinh, KHÔNG xóa học sinh)
   */
  static async deleteClass(id: string): Promise<{ success: boolean; message: string }> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.notFound('Không tìm thấy lớp học cần xóa.');
    }

    const cls = await ClassRoom.findById(id);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học cần xóa.');
    }

    const classNameToRemove = cls.name;

    // Gỡ lớp bị xóa khỏi danh sách lớp của các học sinh liên quan
    const affectedStudents = await Student.find({
      $or: [{ classes: classNameToRemove }, { className: classNameToRemove }],
    });

    await Promise.all(
      affectedStudents.map(async (student) => {
        student.classes = student.classes.filter((c) => c !== classNameToRemove);
        student.className = student.classes[0] || 'Chưa xếp lớp';
        await student.save();
      })
    );

    await Promise.all([
      ClassRoom.findByIdAndDelete(id),
      Attendance.deleteMany({ classId: cls._id }),
      Schedule.deleteMany({ classId: cls._id }),
      HomeworkService.deleteHomeworksByClassId(cls._id),
      LeaveRequest.deleteMany({
        $or: [{ classId: cls._id }, { className: classNameToRemove }],
      }),
      TuitionRecord.deleteMany({ classId: cls._id }),
    ]);

    return { success: true, message: `Đã xóa lớp học ${classNameToRemove} thành công.` };
  }

  /**
   * Thêm nhiều học sinh vào lớp học
   */
  static async addStudentsToClass(
    classId: string,
    studentIds: string[]
  ): Promise<{ addedCount: number; className: string }> {
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const cls = await ClassRoom.findById(classId);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const validIds = studentIds.filter((sid) => mongoose.Types.ObjectId.isValid(sid));
    if (validIds.length === 0) {
      throw AppError.badRequest('Danh sách học sinh không hợp lệ.');
    }

    const students = await Student.find({
      _id: { $in: validIds },
      isDeleted: false,
    });

    let addedCount = 0;
    await Promise.all(
      students.map(async (student) => {
        if (!student.classes.includes(cls.name)) {
          // Loại bỏ placeholder 'Chưa xếp lớp' nếu có
          student.classes = student.classes.filter((c) => c && c !== 'Chưa xếp lớp');
          student.classes.push(cls.name);
          student.className = student.classes[0] || cls.name;
          await student.save();
          addedCount += 1;
        }
      })
    );

    return { addedCount, className: cls.name };
  }

  /**
   * Gỡ một học sinh khỏi lớp học
   */
  static async removeStudentFromClass(
    classId: string,
    studentId: string
  ): Promise<{ studentName: string; className: string }> {
    if (!mongoose.Types.ObjectId.isValid(classId) || !mongoose.Types.ObjectId.isValid(studentId)) {
      throw AppError.notFound('Không tìm thấy lớp học hoặc học sinh.');
    }

    const [cls, student] = await Promise.all([
      ClassRoom.findById(classId),
      Student.findById(studentId),
    ]);

    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }
    if (!student) {
      throw AppError.notFound('Không tìm thấy học sinh.');
    }

    student.classes = student.classes.filter((c) => c !== cls.name);
    student.className = student.classes[0] || 'Chưa xếp lớp';
    await student.save();

    // Gỡ học sinh khỏi bản ghi điểm danh của lớp nếu có
    await Attendance.updateMany(
      { classId: cls._id },
      { $pull: { presentStudentIds: student._id } }
    );

    return { studentName: student.fullName, className: cls.name };
  }

  /**
   * Lấy dữ liệu điểm danh của lớp học theo ngày (YYYY-MM-DD) kèm danh sách học sinh Nghỉ có phép (đơn Đã duyệt)
   */
  static async getAttendance(
    classId: string,
    date: string
  ): Promise<{
    classId: string;
    date: string;
    presentStudentIds: string[];
    approvedLeaves: Array<{
      studentId: string;
      reason: string;
      teacherNote: string;
    }>;
  }> {
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const cls = await ClassRoom.findById(classId).select('_id name').lean();
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const [record, approvedLeaveDocs] = await Promise.all([
      Attendance.findOne({ classId: cls._id, date }),
      LeaveRequest.find({
        $or: [{ classId: cls._id }, { className: cls.name }],
        leaveDate: date,
        status: 'APPROVED',
      })
        .select('studentId reason teacherNote')
        .lean(),
    ]);

    const approvedLeaves = approvedLeaveDocs.map((lv) => ({
      studentId: String(lv.studentId),
      reason: lv.reason || '',
      teacherNote: lv.teacherNote || '',
    }));

    if (!record) {
      return { classId, date, presentStudentIds: [], approvedLeaves };
    }

    const json = record.toJSON() as any;
    return {
      classId: json.classId,
      date: json.date,
      presentStudentIds: json.presentStudentIds || [],
      approvedLeaves,
    };
  }

  /**
   * Lưu trạng thái điểm danh của lớp học theo ngày (YYYY-MM-DD)
   */
  static async saveAttendance(
    classId: string,
    date: string,
    presentStudentIds: string[]
  ): Promise<{ classId: string; date: string; presentStudentIds: string[] }> {
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const cls = await ClassRoom.findById(classId);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const validObjectIds = presentStudentIds
      .filter((sid) => mongoose.Types.ObjectId.isValid(sid))
      .map((sid) => new mongoose.Types.ObjectId(sid));

    const updated = await Attendance.findOneAndUpdate(
      { classId: cls._id, date },
      { $set: { presentStudentIds: validObjectIds } },
      { new: true, upsert: true }
    );

    const json = updated.toJSON() as any;
    return {
      classId: json.classId,
      date: json.date,
      presentStudentIds: json.presentStudentIds || [],
    };
  }

  /**
   * Hàm lõi tổng hợp lịch sử đi học / điểm danh cho 1 hồ sơ Học sinh bất kỳ
   * Hỗ trợ cả chế độ xem theo tháng ('YYYY-MM') lẫn toàn khóa ('all')
   */
  static async buildStudentAttendanceData(
    student: IStudentDocument | null,
    query?: {
      month?: string;
      className?: string;
    }
  ) {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const rawMonth = query?.month?.trim() || defaultMonth;
    const isAllTime = rawMonth.toLowerCase() === 'all';
    const targetMonth = isAllTime
      ? 'all'
      : /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
      ? rawMonth
      : defaultMonth;

    const selectedClass = query?.className?.trim() || 'all';

    const emptyStats = {
      attendanceRate: null as number | null,
      recordedCount: 0,
      presentCount: 0,
      excusedCount: 0,
      excusedRecordedCount: 0,
      absentCount: 0,
      unmarkedCount: 0,
      upcomingCount: 0,
      cancelledCount: 0,
    };

    if (!student) {
      return {
        student: null,
        month: targetMonth,
        selectedClass,
        classes: [],
        stats: emptyStats,
        monthSummaries: [],
        sessions: [],
      };
    }

    const rawClasses =
      Array.isArray(student.classes) && student.classes.length > 0
        ? student.classes
        : student.className
        ? [student.className]
        : [];
    const enrolledSet = new Set(
      rawClasses.map((c) => c.trim()).filter((c) => c && c !== 'Chưa xếp lớp')
    );

    // Tìm thêm mọi lớp trong quá khứ mà học sinh này từng được điểm danh có mặt (nếu từng chuyển lớp)
    const pastPresentClassIds = await Attendance.distinct('classId', {
      presentStudentIds: student._id,
    });

    const classQueryOr: Record<string, unknown>[] = [];
    if (enrolledSet.size > 0) {
      classQueryOr.push({ name: { $in: Array.from(enrolledSet) } });
    }
    if (pastPresentClassIds.length > 0) {
      classQueryOr.push({ _id: { $in: pastPresentClassIds } });
    }

    if (classQueryOr.length === 0) {
      return {
        student: {
          id: student._id.toString(),
          studentCode: student.studentCode,
          fullName: student.fullName,
          classes: [],
        },
        month: targetMonth,
        selectedClass,
        classes: [],
        stats: emptyStats,
        monthSummaries: [],
        sessions: [],
      };
    }

    const classDocs = await ClassRoom.find({ $or: classQueryOr })
      .sort({ grade: 1, name: 1 })
      .lean();

    const classByName = new Map<string, any>();
    const classById = new Map<string, any>();
    for (const c of classDocs) {
      classByName.set(c.name, c);
      classById.set(c._id.toString(), c);
      enrolledSet.add(c.name);
    }

    const allClassNames = Array.from(enrolledSet);
    const classesInfo = allClassNames.map((name) => {
      const doc = classByName.get(name);
      return {
        id: doc ? doc._id.toString() : name,
        name,
        roomNumber: doc?.roomNumber || 'P.201',
        homeroomTeacher: doc?.homeroomTeacher || 'Chị Vân',
        schedule: doc?.schedule || '',
      };
    });

    const filteredClassNames =
      selectedClass !== 'all' && allClassNames.includes(selectedClass)
        ? [selectedClass]
        : allClassNames;

    const filteredClassIds = filteredClassNames
      .map((name) => classByName.get(name)?._id)
      .filter(Boolean);

    let monthStart = '';
    let monthEnd = '';
    if (!isAllTime) {
      const [yearNum, monthNum] = targetMonth.split('-').map(Number);
      const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
      monthStart = `${targetMonth}-01`;
      monthEnd = `${targetMonth}-${String(daysInMonth).padStart(2, '0')}`;
    }

    const scheduleOrConds: Record<string, unknown>[] = [{ className: { $in: filteredClassNames } }];
    if (filteredClassIds.length > 0) {
      scheduleOrConds.push({ classId: { $in: filteredClassIds } });
    }

    const attendanceFilter: Record<string, unknown> = {
      classId: { $in: filteredClassIds },
    };
    const leaveFilter: Record<string, unknown> = {
      studentId: student._id,
      className: { $in: filteredClassNames },
    };

    if (!isAllTime) {
      attendanceFilter.date = { $gte: monthStart, $lte: monthEnd };
      leaveFilter.leaveDate = { $gte: monthStart, $lte: monthEnd };
    }

    const [schedules, attendanceDocs, leaveDocs] = await Promise.all([
      Schedule.find({ $or: scheduleOrConds }).sort({ startTime: 1 }).lean(),
      filteredClassIds.length > 0 ? Attendance.find(attendanceFilter).lean() : Promise.resolve([]),
      LeaveRequest.find(leaveFilter).sort({ createdAt: -1 }).lean(),
    ]);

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

    const studentIdStr = student._id.toString();

    // Map Attendance theo `${className}__${date}`
    const attendanceMap = new Map<
      string,
      { hasRecord: boolean; isPresent: boolean; classId: string }
    >();
    for (const att of attendanceDocs) {
      const clsDoc = classById.get(att.classId.toString());
      const cName = clsDoc?.name;
      if (!cName) continue;
      const presentIds = (att.presentStudentIds || []).map((id: any) => id.toString());
      const hasRecord = presentIds.length > 0;
      const isPresent = presentIds.includes(studentIdStr);
      attendanceMap.set(`${cName}__${att.date}`, {
        hasRecord,
        isPresent,
        classId: att.classId.toString(),
      });
    }

    const leavePriority: Record<string, number> = {
      APPROVED: 3,
      PENDING: 2,
      REJECTED: 1,
    };
    const leaveMap = new Map<
      string,
      {
        status: 'PENDING' | 'APPROVED' | 'REJECTED';
        reason: string;
        teacherNote: string;
      }
    >();
    for (const lv of leaveDocs) {
      const key = `${lv.className}__${lv.leaveDate}`;
      const existing = leaveMap.get(key);
      if (!existing || (leavePriority[lv.status] || 0) > (leavePriority[existing.status] || 0)) {
        leaveMap.set(key, {
          status: lv.status,
          reason: lv.reason || '',
          teacherNote: lv.teacherNote || '',
        });
      }
    }

    type SessionStatus =
      | 'PRESENT'
      | 'EXCUSED'
      | 'ABSENT'
      | 'UNMARKED'
      | 'UPCOMING'
      | 'CANCELLED';

    interface RawSession {
      id: string;
      classId: string;
      className: string;
      roomNumber: string;
      teacherName: string;
      date: string;
      weekdayCode: WeekdayCode;
      weekdayLabel: string;
      startTime: string;
      timeRange: string;
      isCancelled: boolean;
    }

    const rawSessions: RawSession[] = [];
    const coveredClassDateSet = new Set<string>();

    // Xác định khoảng ngày quét lịch định kỳ
    let loopStartStr = monthStart;
    let loopEndStr = monthEnd;

    if (isAllTime) {
      // Giới hạn quét lịch định kỳ tối đa 18 tháng gần nhất đến hôm nay (mọi bản ghi điểm danh cũ hơn vẫn được giữ ở Bước 2)
      const capObj = new Date(now.getFullYear(), now.getMonth() - 18, 1);
      const capStr = `${capObj.getFullYear()}-${String(capObj.getMonth() + 1).padStart(2, '0')}-01`;

      let earliestSch = todayStr;
      for (const sch of schedules) {
        if (sch.startDate && sch.startDate < earliestSch) {
          earliestSch = sch.startDate;
        }
      }
      loopStartStr = earliestSch < capStr ? capStr : earliestSch;
      loopEndStr = todayStr;
    }

    if (loopStartStr && loopEndStr && loopStartStr <= loopEndStr) {
      const [sY, sM, sD] = loopStartStr.split('-').map(Number);
      const [eY, eM, eD] = loopEndStr.split('-').map(Number);
      const cursor = new Date(sY, sM - 1, sD);
      const endDateObj = new Date(eY, eM - 1, eD);

      while (cursor <= endDateObj) {
        const yStr = cursor.getFullYear();
        const mStr = String(cursor.getMonth() + 1).padStart(2, '0');
        const dStr = String(cursor.getDate()).padStart(2, '0');
        const dateStr = `${yStr}-${mStr}-${dStr}`;
        const weekdayCode = JS_DAY_TO_CODE[cursor.getDay()];

        for (const sch of schedules) {
          const cName =
            classById.get(sch.classId?.toString() || '')?.name || sch.className;
          if (!filteredClassNames.includes(cName)) continue;
          if (dateStr < sch.startDate) continue;
          if (sch.endDate && dateStr > sch.endDate) continue;
          if (!Array.isArray(sch.weekdays) || !sch.weekdays.includes(weekdayCode)) continue;

          const clsDoc = classByName.get(cName);
          const isCancelled = Array.isArray(sch.cancelledDates)
            ? sch.cancelledDates.includes(dateStr)
            : false;

          const sessionKey = `${cName}__${dateStr}`;
          const exactKey = `${cName}__${dateStr}__${sch.startTime}`;
          if (rawSessions.some((r) => r.id === exactKey)) continue;

          coveredClassDateSet.add(sessionKey);
          rawSessions.push({
            id: exactKey,
            classId: clsDoc ? clsDoc._id.toString() : sch.classId?.toString() || cName,
            className: cName,
            roomNumber: sch.roomNumber || clsDoc?.roomNumber || 'P.201',
            teacherName: clsDoc?.homeroomTeacher || 'Chị Vân',
            date: dateStr,
            weekdayCode,
            weekdayLabel: WEEKDAY_LABELS[weekdayCode],
            startTime: sch.startTime || '00:00',
            timeRange: `${sch.startTime} - ${sch.endTime}`,
            isCancelled,
          });
        }

        cursor.setDate(cursor.getDate() + 1);
      }
    }

    // 2. Bổ sung mọi buổi điểm danh thực tế ngoài lịch cố định (học bù, lớp chưa cài lịch, hoặc lịch sử cũ)
    for (const [key, attInfo] of attendanceMap.entries()) {
      if (!attInfo.hasRecord && !attInfo.isPresent) continue;
      if (coveredClassDateSet.has(key)) continue;

      const [cName, dateStr] = key.split('__');
      const [y, m, d] = dateStr.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      const weekdayCode = JS_DAY_TO_CODE[dateObj.getDay()];
      const clsDoc = classByName.get(cName);

      coveredClassDateSet.add(key);
      rawSessions.push({
        id: `${cName}__${dateStr}__adhoc`,
        classId: clsDoc ? clsDoc._id.toString() : attInfo.classId,
        className: cName,
        roomNumber: clsDoc?.roomNumber || 'P.201',
        teacherName: clsDoc?.homeroomTeacher || 'Chị Vân',
        date: dateStr,
        weekdayCode,
        weekdayLabel: WEEKDAY_LABELS[weekdayCode],
        startTime: '18:00',
        timeRange: 'Buổi học ghi nhận điểm danh',
        isCancelled: false,
      });
    }

    // 3. Bổ sung các ngày có đơn xin nghỉ (Đã duyệt / Chờ duyệt)
    for (const [key, lvInfo] of leaveMap.entries()) {
      if (lvInfo.status === 'REJECTED') continue;
      if (coveredClassDateSet.has(key)) continue;

      const [cName, dateStr] = key.split('__');
      const [y, m, d] = dateStr.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      const weekdayCode = JS_DAY_TO_CODE[dateObj.getDay()];
      const clsDoc = classByName.get(cName);

      coveredClassDateSet.add(key);
      rawSessions.push({
        id: `${cName}__${dateStr}__leave`,
        classId: clsDoc ? clsDoc._id.toString() : cName,
        className: cName,
        roomNumber: clsDoc?.roomNumber || 'P.201',
        teacherName: clsDoc?.homeroomTeacher || 'Chị Vân',
        date: dateStr,
        weekdayCode,
        weekdayLabel: WEEKDAY_LABELS[weekdayCode],
        startTime: '18:00',
        timeRange: 'Theo đơn xin nghỉ',
        isCancelled: false,
      });
    }

    // Chế độ toàn khóa ('all'): sắp xếp ngày mới nhất lên đầu để tra cứu nhanh
    // Chế độ theo tháng ('YYYY-MM'): sắp xếp tăng dần theo ngày trong tháng
    rawSessions.sort((a, b) => {
      if (a.date !== b.date) {
        return isAllTime ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
      }
      return a.startTime.localeCompare(b.startTime);
    });

    let recordedCount = 0;
    let presentCount = 0;
    let excusedCount = 0;
    let excusedRecordedCount = 0;
    let absentCount = 0;
    let unmarkedCount = 0;
    let upcomingCount = 0;
    let cancelledCount = 0;

    const monthBucketMap = new Map<
      string,
      {
        month: string;
        presentCount: number;
        excusedCount: number;
        absentCount: number;
        recordedCount: number;
        totalSessions: number;
      }
    >();

    const sessions = rawSessions.map((raw) => {
      const key = `${raw.className}__${raw.date}`;
      const att = attendanceMap.get(key);
      const lv = leaveMap.get(key);

      let status: SessionStatus;
      let countedInRate = false;

      if (raw.isCancelled) {
        status = 'CANCELLED';
        cancelledCount += 1;
      } else if (att?.isPresent) {
        status = 'PRESENT';
        countedInRate = true;
        recordedCount += 1;
        presentCount += 1;
      } else if (lv?.status === 'APPROVED') {
        status = 'EXCUSED';
        excusedCount += 1;
        if (att?.hasRecord || raw.date < todayStr) {
          countedInRate = true;
          recordedCount += 1;
          excusedRecordedCount += 1;
        }
      } else if (att?.hasRecord) {
        status = 'ABSENT';
        countedInRate = true;
        recordedCount += 1;
        absentCount += 1;
      } else if (raw.date <= todayStr) {
        status = 'UNMARKED';
        unmarkedCount += 1;
      } else {
        status = 'UPCOMING';
        upcomingCount += 1;
      }

      const ym = raw.date.slice(0, 7);
      const bucket = monthBucketMap.get(ym) || {
        month: ym,
        presentCount: 0,
        excusedCount: 0,
        absentCount: 0,
        recordedCount: 0,
        totalSessions: 0,
      };
      bucket.totalSessions += 1;
      if (status === 'PRESENT') bucket.presentCount += 1;
      if (status === 'EXCUSED') bucket.excusedCount += 1;
      if (status === 'ABSENT') bucket.absentCount += 1;
      if (countedInRate) bucket.recordedCount += 1;
      monthBucketMap.set(ym, bucket);

      return {
        id: raw.id,
        classId: raw.classId,
        className: raw.className,
        roomNumber: raw.roomNumber,
        teacherName: raw.teacherName,
        date: raw.date,
        weekdayCode: raw.weekdayCode,
        weekdayLabel: raw.weekdayLabel,
        timeRange: raw.timeRange,
        status,
        countedInRate,
        leaveStatus: lv?.status || null,
        leaveReason: lv?.reason || '',
        teacherNote: lv?.teacherNote || '',
      };
    });

    const monthSummaries = Array.from(monthBucketMap.values()).sort((a, b) =>
      b.month.localeCompare(a.month)
    );

    const attendanceRate =
      recordedCount > 0 ? Math.round((presentCount / recordedCount) * 1000) / 10 : null;

    return {
      student: {
        id: student._id.toString(),
        studentCode: student.studentCode,
        fullName: student.fullName,
        classes: allClassNames,
      },
      month: targetMonth,
      selectedClass,
      classes: classesInfo,
      stats: {
        attendanceRate,
        recordedCount,
        presentCount,
        excusedCount,
        excusedRecordedCount,
        absentCount,
        unmarkedCount,
        upcomingCount,
        cancelledCount,
      },
      monthSummaries,
      sessions,
    };
  }

  /**
   * Tổng hợp dữ liệu trang "Điểm danh của tôi" cho Học sinh đang đăng nhập
   */
  static async getMyAttendance(
    requestUser?: {
      userId: string;
      role: string;
      studentCode?: string | null;
      email?: string;
    },
    query?: {
      month?: string;
      className?: string;
    }
  ) {
    const student = await LeaveRequestService.resolveStudentProfile(requestUser);
    return ClassService.buildStudentAttendanceData(student, query);
  }

  /**
   * Giáo viên (hoặc chính học sinh đó) tra cứu toàn bộ ngày đi học / điểm danh theo ID hoặc mã học sinh
   */
  static async getStudentAttendanceById(
    studentIdOrCode: string,
    query?: {
      month?: string;
      className?: string;
    }
  ) {
    let student: IStudentDocument | null = null;
    if (mongoose.Types.ObjectId.isValid(studentIdOrCode)) {
      student = await Student.findById(studentIdOrCode);
    }
    if (!student) {
      student = await Student.findOne({
        studentCode: String(studentIdOrCode || '').trim().toUpperCase(),
      });
    }
    if (!student) {
      throw AppError.notFound('Không tìm thấy hồ sơ học sinh yêu cầu.');
    }

    return ClassService.buildStudentAttendanceData(student, query);
  }

  /**
   * Giáo viên đổi nhanh trạng thái Có mặt / Vắng của 1 học sinh trên 1 ngày cụ thể (atomic $addToSet / $pull)
   */
  static async toggleSingleStudentAttendance(
    classId: string,
    studentId: string,
    date: string,
    present: boolean
  ) {
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      throw AppError.badRequest('Mã lớp học không hợp lệ.');
    }
    if (!mongoose.Types.ObjectId.isValid(studentId)) {
      throw AppError.badRequest('Mã học sinh không hợp lệ.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw AppError.badRequest('Ngày điểm danh phải có định dạng YYYY-MM-DD.');
    }

    const [cls, student] = await Promise.all([
      ClassRoom.findById(classId),
      Student.findById(studentId),
    ]);

    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }
    if (!student) {
      throw AppError.notFound('Không tìm thấy học sinh.');
    }

    const updated = present
      ? await Attendance.findOneAndUpdate(
          { classId: cls._id, date },
          { $addToSet: { presentStudentIds: student._id } },
          { new: true, upsert: true }
        )
      : await Attendance.findOneAndUpdate(
          { classId: cls._id, date },
          { $pull: { presentStudentIds: student._id } },
          { new: true }
        );

    const presentIds = updated
      ? (updated.presentStudentIds || []).map((id: any) => id.toString())
      : [];

    return {
      classId: cls._id.toString(),
      className: cls.name,
      studentId: student._id.toString(),
      studentName: student.fullName,
      date,
      present: presentIds.includes(student._id.toString()),
      presentCount: presentIds.length,
    };
  }
}
