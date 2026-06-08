import mongoose, { Schema, Document } from "mongoose";

export interface ICredential extends Document<string> {
  id: string;
  name: string;
  value: string; // Encrypted
  type: "password" | "username" | "api_key" | "other" | "login_pair";
  description?: string;
  clientName?: string;
  projectName?: string;
  // For login_pair type
  usernameValue?: string; // Encrypted username
  passwordValue?: string; // Encrypted password
  createdAt: Date;
  updatedAt: Date;
}

const CredentialSchema = new Schema<ICredential>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => {
        return `cred_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      },
    },
    name: { type: String, required: true },
    value: { type: String, required: true }, // Encrypted value
    type: {
      type: String,
      enum: ["password", "username", "api_key", "other", "login_pair"],
      required: true,
    },
    description: { type: String },
    clientName: { type: String },
    projectName: { type: String },
    // For login_pair type
    usernameValue: { type: String }, // Encrypted username
    passwordValue: { type: String }, // Encrypted password
  },
  {
    timestamps: true,
    _id: false,
  }
);

CredentialSchema.virtual("id").get(function () {
  return this._id;
});

CredentialSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const CredentialModel = mongoose.model<ICredential>("Credential", CredentialSchema);

