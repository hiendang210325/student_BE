import mongoose, { Document, Schema, Model } from 'mongoose';

export interface IAttendance {
  classId: mongoose.Types.ObjectId;
  date: string; // Định dạng YYYY-MM-DD
  presentStudentIds: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export interface IAttendanceDocument extends IAttendance, Document {}

export interface IAttendanceModel extends Model<IAttendanceDocument> {}

const attendanceSchema = new Schema<IAttendanceDocument, IAttendanceModel>(
  {
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'ClassRoom',
      required: true,
      index: true,
    },
    date: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Ngày điểm danh phải có định dạng YYYY-MM-DD'],
    },
    presentStudentIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Student',
      },
    ],
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        ret.classId = ret.classId ? ret.classId.toString() : '';
        ret.presentStudentIds = Array.isArray(ret.presentStudentIds)
          ? ret.presentStudentIds.map((sid: any) => sid.toString())
          : [];
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Mỗi lớp học chỉ có duy nhất một bản ghi điểm danh cho mỗi ngày
attendanceSchema.index({ classId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ presentStudentIds: 1, date: -1 });
attendanceSchema.index({ date: 1 });

export const Attendance = mongoose.model<IAttendanceDocument, IAttendanceModel>(
  'Attendance',
  attendanceSchema
);
