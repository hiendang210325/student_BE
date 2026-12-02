import mongoose, { Document, Schema, Model } from 'mongoose';

export type SubmissionStatus = 'pending' | 'graded';

export interface ISubmissionPhoto {
  id: string;
  originalName: string;
  storedName: string;
  url: string;
  sizeBytes: number;
}

export interface ISubmission {
  homeworkId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  photos: ISubmissionPhoto[];
  status: SubmissionStatus;
  isLate: boolean;
  submittedAt: Date;
  score?: number;
  comment?: string;
  gradedAt?: Date;
  gradedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ISubmissionDocument extends ISubmission, Document {}

export interface ISubmissionModel extends Model<ISubmissionDocument> {}

const submissionPhotoSchema = new Schema<ISubmissionPhoto>(
  {
    id: { type: String, required: true },
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    sizeBytes: { type: Number, default: 0 },
  },
  { _id: false }
);

const submissionSchema = new Schema<ISubmissionDocument, ISubmissionModel>(
  {
    homeworkId: {
      type: Schema.Types.ObjectId,
      ref: 'Homework',
      required: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      index: true,
    },
    photos: {
      type: [submissionPhotoSchema],
      default: [],
    },
    status: {
      type: String,
      enum: ['pending', 'graded'],
      default: 'pending',
      index: true,
    },
    isLate: {
      type: Boolean,
      default: false,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    score: {
      type: Number,
      min: 0,
      max: 10,
      default: undefined,
    },
    comment: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    gradedAt: {
      type: Date,
      default: undefined,
    },
    gradedByName: {
      type: String,
      default: undefined,
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        if (ret.homeworkId) ret.homeworkId = ret.homeworkId.toString();
        if (ret.studentId) ret.studentId = ret.studentId.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

submissionSchema.index({ homeworkId: 1, studentId: 1 }, { unique: true });
submissionSchema.index({ studentId: 1, status: 1, gradedAt: -1 });

export const Submission = mongoose.model<ISubmissionDocument, ISubmissionModel>(
  'Submission',
  submissionSchema
);
