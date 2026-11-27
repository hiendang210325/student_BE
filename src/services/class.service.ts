import mongoose from 'mongoose';
import { ClassRoom } from '../models/class.model.js';
import { Student, IStudentDocument } from '../models/student.model.js';
import { Attendance } from '../models/attendance.model.js';
import { Schedule } from '../models/schedule.model.js';
import { Homework } from '../models/homework.model.js';
import { HomeworkService } from './homework.service.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { TuitionRecord } from '../models/tuition.model.js';
import { AppError } from '../utils/apiError.js';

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
}
