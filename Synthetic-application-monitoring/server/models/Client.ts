import mongoose, { Schema, Document } from "mongoose";

export interface IClient extends Document {
  id: string;
  name: string;
  logoUrl?: string;
  createdAt: Date;
}

const ClientSchema = new Schema<IClient>(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, unique: true, trim: true },
    logoUrl: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  {
    toJSON: { virtuals: false },
    toObject: { virtuals: false },
  }
);

ClientSchema.index({ name: 1 });

export const Client = mongoose.model<IClient>("Client", ClientSchema);
