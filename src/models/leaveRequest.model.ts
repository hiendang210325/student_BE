import mongoose, { Document, Schema, Model } from 'mongoose';

export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ILeaveRequest {
  studentId: mongoose.Types.ObjectId;
  studentCode: string;
  studentName: string;
  classId?: mongoose.Types.ObjectId | null;
  className: string;
  leaveDate: string; // YYYY-MM-DD
  reason: string;
  status: LeaveRequestStatus;
  teacherNote: string;
  reviewedAt?: Date | null;
  reviewedByName?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ILeaveRequestDocument extends ILeaveRequest, Document {}

export interface ILeaveRequestModel extends Model<ILeaveRequestDocument> {}

const leaveRequestSchema = new Schema<ILeaveRequestDocument, ILeaveRequestModel>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      index: true,
    },
    studentCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    studentName: {
      type: String,
      required: true,
      trim: true,
    },
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'ClassRoom',
      default: null,
      index: true,
    },
    className: {
      type: String,
      required: [true, 'Lớp xin nghỉ là bắt buộc'],
      trim: true,
      index: true,
    },
    leaveDate: {
      type: String,
      required: [true, 'Ngày xin nghỉ là bắt buộc'],
      trim: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Ngày xin nghỉ phải có định dạng YYYY-MM-DD'],
      index: true,
    },
    reason: {
      type: String,
      required: [true, 'Lý do xin nghỉ là bắt buộc'],
      trim: true,
      maxlength: [300, 'Lý do xin nghỉ tối đa 300 ký tự'],
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    teacherNote: {
      type: String,
      default: '',
      trim: true,
      maxlength: [300, 'Lời nhắn của giáo viên tối đa 300 ký tự'],
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewedByName: {
      type: String,
      default: null,
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        if (ret.studentId) ret.studentId = ret.studentId.toString();
        if (ret.classId) ret.classId = ret.classId.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

leaveRequestSchema.index({ studentId: 1, className: 1, leaveDate: 1 });
leaveRequestSchema.index({ className: 1, leaveDate: 1, status: 1 });
leaveRequestSchema.index({ status: 1, createdAt: -1 });

export const LeaveRequest = mongoose.model<
  ILeaveRequestDocument,
  ILeaveRequestModel
>('LeaveRequest', leaveRequestSchema);
