import mongoose from 'mongoose';
import {
  TuitionRecord,
  TuitionPaymentMethod,
  TuitionPaymentStatus,
} from '../models/tuition.model.js';
import { ClassRoom } from '../models/class.model.js';
import { Student, IStudentDocument } from '../models/student.model.js';
import { Attendance } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { User } from '../models/user.model.js';
import { MailService } from './mail.service.js';
import { NotificationService } from './notification.service.js';
import { AppError } from '../utils/apiError.js';

const formatCurrencyVND = (amount: number): string => {
  const rounded = Math.max(0, Math.round(amount || 0));
  return `${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đ`;
};

const removeVietnameseTones = (str: string): string => {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
};

export class TuitionService {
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
   * 1. Admin lấy tổng quan học phí của tất cả các lớp trong tháng/năm được chọn
   */
  static async getClassesTuitionOverview(month: number, year: number) {
    const [classes, activeStudents, records] = await Promise.all([
      ClassRoom.find().sort({ grade: 1, name: 1 }),
      Student.find({ isDeleted: false }).select('_id classes').lean(),
      TuitionRecord.find({ month, year }).lean(),
    ]);

    const studentsByClassName = new Map<string, Set<string>>();
    for (const cls of classes) {
      studentsByClassName.set(cls.name, new Set());
    }
    for (const st of activeStudents) {
      const sid = String(st._id);
      for (const cName of st.classes || []) {
        const set = studentsByClassName.get(cName);
        if (set) set.add(sid);
      }
    }

    const recordsByClassId = new Map<string, typeof records>();
    for (const r of records) {
      const cid = String(r.classId);
      const arr = recordsByClassId.get(cid) || [];
      arr.push(r);
      recordsByClassId.set(cid, arr);
    }

    let totalStudentsAll = 0;
    let totalPaidCount = 0;
    let totalUnpaidCount = 0;
    let totalUnsetCount = 0;
    let totalExpectedAmount = 0;
    let totalCollectedAmount = 0;

    const items = classes.map((cls) => {
      const clsJson = cls.toJSON() as any;
      const cid = clsJson.id || cls._id.toString();
      const activeSet = studentsByClassName.get(cls.name) || new Set<string>();
      const clsRecords = (recordsByClassId.get(cid) || []).filter((r) =>
        activeSet.has(String(r.studentId))
      );

      const recordMap = new Map<string, (typeof clsRecords)[number]>();
      for (const r of clsRecords) {
        recordMap.set(String(r.studentId), r);
      }

      let paidCount = 0;
      let unpaidCount = 0;
      let expectedAmount = 0;
      let collectedAmount = 0;

      for (const sid of activeSet) {
        const rec = recordMap.get(sid);
        if (rec) {
          expectedAmount += rec.amount || 0;
          if (rec.status === 'PAID') {
            paidCount += 1;
            collectedAmount += rec.amount || 0;
          } else {
            unpaidCount += 1;
          }
        }
      }

      const studentCount = activeSet.size;
      const unsetCount = Math.max(0, studentCount - paidCount - unpaidCount);

      totalStudentsAll += studentCount;
      totalPaidCount += paidCount;
      totalUnpaidCount += unpaidCount;
      totalUnsetCount += unsetCount;
      totalExpectedAmount += expectedAmount;
      totalCollectedAmount += collectedAmount;

      return {
        id: cid,
        name: cls.name,
        grade: cls.grade,
        roomNumber: cls.roomNumber || '',
        schedule: cls.schedule || '',
        colorTheme: cls.colorTheme || null,
        studentCount,
        paidCount,
        unpaidCount,
        unsetCount,
        expectedAmount,
        collectedAmount,
      };
    });

    return {
      month,
      year,
      summary: {
        totalClasses: items.length,
        totalStudents: totalStudentsAll,
        paidCount: totalPaidCount,
        unpaidCount: totalUnpaidCount,
        unsetCount: totalUnsetCount,
        expectedAmount: totalExpectedAmount,
        collectedAmount: totalCollectedAmount,
        remainingAmount: Math.max(0, totalExpectedAmount - totalCollectedAmount),
      },
      items,
    };
  }

  /**
   * 2. Admin lấy chi tiết danh sách học phí của 1 lớp theo tháng/năm (kèm thống kê số buổi đi học & nghỉ có phép từ Điểm danh)
   */
  static async getClassTuitionDetail(classId: string, month: number, year: number) {
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      throw AppError.notFound('Không tìm thấy lớp học yêu cầu.');
    }

    const cls = await ClassRoom.findById(classId);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học yêu cầu.');
    }

    const ymPrefix = `${year}-${String(month).padStart(2, '0')}-`;

    const [students, tuitionRecords, attendanceDocs, approvedLeaveDocs] =
      await Promise.all([
        Student.find({
          isDeleted: false,
          classes: cls.name,
        })
          .sort({ studentCode: 1, fullName: 1 })
          .lean(),
        TuitionRecord.find({
          classId: cls._id,
          month,
          year,
        }).lean(),
        Attendance.find({
          classId: cls._id,
          date: { $regex: `^${ymPrefix}` },
        }).lean(),
        LeaveRequest.find({
          $or: [{ classId: cls._id }, { className: cls.name }],
          leaveDate: { $regex: `^${ymPrefix}` },
          status: 'APPROVED',
        })
          .select('studentId leaveDate')
          .lean(),
      ]);

    const totalClassSessionsInMonth = attendanceDocs.length;

    const attendedCountMap = new Map<string, number>();
    for (const att of attendanceDocs) {
      for (const sidObj of att.presentStudentIds || []) {
        const sid = String(sidObj);
        attendedCountMap.set(sid, (attendedCountMap.get(sid) || 0) + 1);
      }
    }

    const excusedCountMap = new Map<string, number>();
    for (const lv of approvedLeaveDocs) {
      const sid = String(lv.studentId);
      excusedCountMap.set(sid, (excusedCountMap.get(sid) || 0) + 1);
    }

    const tuitionMap = new Map<string, (typeof tuitionRecords)[number]>();
    for (const tr of tuitionRecords) {
      tuitionMap.set(String(tr.studentId), tr);
    }

    let paidCount = 0;
    let unpaidCount = 0;
    let unsetCount = 0;
    let expectedAmount = 0;
    let collectedAmount = 0;

    const studentRows = students.map((st) => {
      const sid = String(st._id);
      const rec = tuitionMap.get(sid);
      const attendedCount = attendedCountMap.get(sid) || 0;
      const excusedLeaveCount = excusedCountMap.get(sid) || 0;

      if (!rec) {
        unsetCount += 1;
        return {
          studentId: sid,
          studentCode: st.studentCode,
          fullName: st.fullName,
          email: st.email || '',
          parentPhone: st.parentPhone || '',
          attendedCount,
          excusedLeaveCount,
          tuitionStatus: 'UNSET' as const,
          record: null,
        };
      }

      expectedAmount += rec.amount || 0;
      if (rec.status === 'PAID') {
        paidCount += 1;
        collectedAmount += rec.amount || 0;
      } else {
        unpaidCount += 1;
      }

      return {
        studentId: sid,
        studentCode: st.studentCode,
        fullName: st.fullName,
        email: st.email || '',
        parentPhone: st.parentPhone || '',
        attendedCount,
        excusedLeaveCount,
        tuitionStatus: rec.status as 'UNPAID' | 'PAID',
        record: {
          id: String(rec._id),
          amount: rec.amount,
          attendedCountSnapshot: rec.attendedCountSnapshot ?? null,
          unitPriceSnapshot: rec.unitPriceSnapshot ?? null,
          teacherComment: rec.teacherComment || '',
          status: rec.status,
          paymentMethod: rec.paymentMethod || null,
          paidAt: rec.paidAt || null,
          emailSentAt: rec.emailSentAt || null,
          updatedAt: rec.updatedAt,
        },
      };
    });

    const clsJson = cls.toJSON() as any;

    return {
      classInfo: {
        id: clsJson.id || cls._id.toString(),
        name: cls.name,
        grade: cls.grade,
        roomNumber: cls.roomNumber || '',
        schedule: cls.schedule || '',
      },
      month,
      year,
      totalClassSessionsInMonth,
      summary: {
        totalStudents: studentRows.length,
        paidCount,
        unpaidCount,
        unsetCount,
        expectedAmount,
        collectedAmount,
        remainingAmount: Math.max(0, expectedAmount - collectedAmount),
      },
      students: studentRows,
    };
  }

  /**
   * 3. Admin lưu / cập nhật phiếu học phí cho từng học sinh
   */
  static async upsertStudentTuition(
    classId: string,
    studentId: string,
    payload: {
      month: number;
      year: number;
      amount: number;
      teacherComment?: string;
      status?: TuitionPaymentStatus;
      paymentMethod?: TuitionPaymentMethod | null;
      attendedCountSnapshot?: number | null;
      unitPriceSnapshot?: number | null;
    }
  ) {
    if (
      !mongoose.Types.ObjectId.isValid(classId) ||
      !mongoose.Types.ObjectId.isValid(studentId)
    ) {
      throw AppError.badRequest('Lớp học hoặc học sinh không hợp lệ.');
    }

    const [cls, student] = await Promise.all([
      ClassRoom.findById(classId),
      Student.findOne({ _id: studentId, isDeleted: false }),
    ]);

    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }
    if (!student) {
      throw AppError.notFound('Không tìm thấy hồ sơ học sinh.');
    }

    const existing = await TuitionRecord.findOne({
      classId: cls._id,
      studentId: student._id,
      month: payload.month,
      year: payload.year,
    });

    const targetStatus: TuitionPaymentStatus =
      payload.status || existing?.status || 'UNPAID';

    let paidAt: Date | null = existing?.paidAt || null;
    let paymentMethod: TuitionPaymentMethod | null =
      payload.paymentMethod !== undefined
        ? payload.paymentMethod
        : existing?.paymentMethod || null;

    if (targetStatus === 'PAID') {
      if (!paidAt) paidAt = new Date();
      if (!paymentMethod) paymentMethod = 'TRANSFER';
    } else {
      paidAt = null;
      paymentMethod = null;
    }

    const updated = await TuitionRecord.findOneAndUpdate(
      {
        classId: cls._id,
        studentId: student._id,
        month: payload.month,
        year: payload.year,
      },
      {
        $set: {
          className: cls.name,
          studentCode: student.studentCode,
          studentName: student.fullName,
          amount: Math.max(0, Math.round(payload.amount)),
          teacherComment: String(payload.teacherComment ?? '').trim(),
          status: targetStatus,
          paymentMethod,
          paidAt,
          attendedCountSnapshot:
            payload.attendedCountSnapshot !== undefined
              ? payload.attendedCountSnapshot
              : existing?.attendedCountSnapshot ?? null,
          unitPriceSnapshot:
            payload.unitPriceSnapshot !== undefined
              ? payload.unitPriceSnapshot
              : existing?.unitPriceSnapshot ?? null,
        },
      },
      { new: true, upsert: true }
    );

    // Nếu tạo phiếu mới và đang ở trạng thái chờ đóng thì tự động thông báo cho học sinh
    if (!existing && targetStatus === 'UNPAID') {
      await NotificationService.notifyTuitionSlipCreated({
        studentId: student._id,
        studentName: student.fullName,
        className: cls.name,
        month: payload.month,
        year: payload.year,
        amount: updated.amount,
      });
    }

    return updated.toJSON();
  }

  /**
   * 4. Admin áp mức học phí hàng loạt cho cả lớp (Mức cố định trọn gói hoặc Số buổi đi học × Đơn giá/buổi)
   */
  static async bulkApplyClassTuition(
    classId: string,
    payload: {
      month: number;
      year: number;
      mode: 'FIXED' | 'PER_SESSION';
      fixedAmount?: number;
      unitPrice?: number;
      overwriteExisting?: boolean;
      defaultComment?: string;
    }
  ): Promise<{ appliedCount: number; skippedCount: number }> {
    if (!mongoose.Types.ObjectId.isValid(classId)) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    const cls = await ClassRoom.findById(classId);
    if (!cls) {
      throw AppError.notFound('Không tìm thấy lớp học.');
    }

    if (
      payload.mode === 'FIXED' &&
      (payload.fixedAmount === undefined || payload.fixedAmount < 0)
    ) {
      throw AppError.badRequest('Vui lòng nhập mức học phí trọn gói hợp lệ.');
    }

    if (
      payload.mode === 'PER_SESSION' &&
      (payload.unitPrice === undefined || payload.unitPrice < 0)
    ) {
      throw AppError.badRequest('Vui lòng nhập đơn giá 1 buổi học hợp lệ.');
    }

    const ymPrefix = `${payload.year}-${String(payload.month).padStart(2, '0')}-`;

    const [students, existingRecords, attendanceDocs] = await Promise.all([
      Student.find({ isDeleted: false, classes: cls.name }).lean(),
      TuitionRecord.find({
        classId: cls._id,
        month: payload.month,
        year: payload.year,
      }).lean(),
      payload.mode === 'PER_SESSION'
        ? Attendance.find({
            classId: cls._id,
            date: { $regex: `^${ymPrefix}` },
          }).lean()
        : Promise.resolve([]),
    ]);

    const attendedMap = new Map<string, number>();
    for (const att of attendanceDocs) {
      for (const sidObj of att.presentStudentIds || []) {
        const sid = String(sidObj);
        attendedMap.set(sid, (attendedMap.get(sid) || 0) + 1);
      }
    }

    const existingMap = new Map<string, (typeof existingRecords)[number]>();
    for (const rec of existingRecords) {
      existingMap.set(String(rec.studentId), rec);
    }

    let appliedCount = 0;
    let skippedCount = 0;

    for (const st of students) {
      const sid = String(st._id);
      const existing = existingMap.get(sid);

      // Không bao giờ tự động ghi đè phiếu đã đóng tiền (PAID)
      if (existing?.status === 'PAID') {
        skippedCount += 1;
        continue;
      }

      if (existing && !payload.overwriteExisting) {
        skippedCount += 1;
        continue;
      }

      const attendedCount = attendedMap.get(sid) || 0;
      const computedAmount =
        payload.mode === 'FIXED'
          ? Math.round(payload.fixedAmount || 0)
          : Math.round(attendedCount * (payload.unitPrice || 0));

      const nextComment = payload.defaultComment?.trim()
        ? payload.defaultComment.trim()
        : existing?.teacherComment || '';

      await TuitionRecord.findOneAndUpdate(
        {
          classId: cls._id,
          studentId: st._id,
          month: payload.month,
          year: payload.year,
        },
        {
          $set: {
            className: cls.name,
            studentCode: st.studentCode,
            studentName: st.fullName,
            amount: computedAmount,
            teacherComment: nextComment,
            status: 'UNPAID',
            attendedCountSnapshot:
              payload.mode === 'PER_SESSION' ? attendedCount : null,
            unitPriceSnapshot:
              payload.mode === 'PER_SESSION'
                ? Math.round(payload.unitPrice || 0)
                : null,
          },
        },
        { upsert: true, new: true }
      );

      if (!existing) {
        await NotificationService.notifyTuitionSlipCreated({
          studentId: st._id,
          studentName: st.fullName,
          className: cls.name,
          month: payload.month,
          year: payload.year,
          amount: computedAmount,
        });
      }

      appliedCount += 1;
    }

    return { appliedCount, skippedCount };
  }

  /**
   * 5. Admin chuyển nhanh trạng thái Đã đóng (PAID) / Chờ đóng (UNPAID)
   */
  static async updatePaymentStatus(
    recordId: string,
    status: TuitionPaymentStatus,
    paymentMethod: TuitionPaymentMethod = 'TRANSFER'
  ) {
    if (!mongoose.Types.ObjectId.isValid(recordId)) {
      throw AppError.notFound('Không tìm thấy phiếu học phí.');
    }

    const record = await TuitionRecord.findById(recordId);
    if (!record) {
      throw AppError.notFound('Không tìm thấy phiếu học phí.');
    }

    record.status = status;
    if (status === 'PAID') {
      record.paidAt = new Date();
      record.paymentMethod = paymentMethod;
    } else {
      record.paidAt = null;
      record.paymentMethod = null;
    }

    await record.save();
    return record.toJSON();
  }

  /**
   * 6. Admin gửi thông báo Phiếu học phí qua Email cho học sinh / phụ huynh
   */
  static async sendTuitionSlipEmail(recordId: string) {
    if (!mongoose.Types.ObjectId.isValid(recordId)) {
      throw AppError.notFound('Không tìm thấy phiếu học phí.');
    }

    const record = await TuitionRecord.findById(recordId);
    if (!record) {
      throw AppError.notFound('Vui lòng bấm Lưu phiếu học phí trước khi gửi Email.');
    }

    const student = await Student.findById(record.studentId).select('email fullName').lean();
    const targetEmail = (student?.email || '').trim();

    if (!targetEmail) {
      throw AppError.badRequest(
        `Hồ sơ học sinh ${record.studentName} hiện chưa cập nhật địa chỉ Email.`
      );
    }

    const monthPadded = String(record.month).padStart(2, '0');
    const monthLabel = `${monthPadded}/${record.year}`;
    const transferContent = `${record.studentCode} - ${removeVietnameseTones(
      record.className
    )} - T${monthPadded}`;

    const sent = await MailService.sendTuitionSlipEmail({
      to: targetEmail,
      studentName: record.studentName,
      studentCode: record.studentCode,
      className: record.className,
      monthLabel,
      formattedAmount: formatCurrencyVND(record.amount),
      transferContent,
      teacherComment: record.teacherComment,
      status: record.status,
    });

    if (!sent) {
      throw AppError.internal('Không thể gửi Email lúc này, vui lòng thử lại sau.');
    }

    record.emailSentAt = new Date();
    await record.save();

    return {
      email: targetEmail,
      record: record.toJSON(),
    };
  }

  /**
   * 7. Học sinh / Phụ huynh xem danh sách Phiếu học phí của mình
   */
  static async getMyTuitionSlips(requestUser?: {
    userId: string;
    role: string;
    studentCode?: string | null;
    email?: string;
  }) {
    const student = await this.resolveStudentProfile(requestUser);
    if (!student) {
      return {
        student: null,
        unpaidCount: 0,
        items: [],
      };
    }

    const slips = await TuitionRecord.find({ studentId: student._id }).sort({
      year: -1,
      month: -1,
      updatedAt: -1,
    });

    const jsonItems = slips.map((doc) => doc.toJSON());
    const unpaidCount = jsonItems.filter((i) => i.status === 'UNPAID').length;

    return {
      student: {
        id: student._id.toString(),
        studentCode: student.studentCode,
        fullName: student.fullName,
        classes: student.classes || [],
      },
      unpaidCount,
      items: jsonItems,
    };
  }
}
