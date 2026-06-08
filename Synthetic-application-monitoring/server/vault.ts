import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";
import { CredentialModel } from "./models/Credential";

/**
 * Encryption key derived from VAULT_SECRET + VAULT_SALT environment variables.
 * Set both in .env for production. Using a unique VAULT_SALT per deployment
 * prevents precomputation attacks if VAULT_SECRET is ever leaked.
 */
function getEncryptionKey(): Buffer {
  const secret = process.env.VAULT_SECRET || "default-vault-secret-change-in-production";
  const salt = process.env.VAULT_SALT || "synthmon-vault-salt-v1-change-in-production";
  return scryptSync(secret, salt, 32);
}

/**
 * Encrypt a value using AES-256-GCM
 */
function encrypt(value: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  
  let encrypted = cipher.update(value, "utf8", "hex");
  encrypted += cipher.final("hex");
  
  const authTag = cipher.getAuthTag();
  
  // Return iv:authTag:encrypted
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Decrypt a value using AES-256-GCM
 */
function decrypt(encryptedValue: string): string {
  const key = getEncryptionKey();
  const [ivHex, authTagHex, encrypted] = encryptedValue.split(":");
  
  if (!ivHex || !authTagHex || !encrypted) {
    throw new Error("Invalid encrypted value format");
  }
  
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  
  let decrypted = decipher.update(encrypted, "hex", "utf8");
  decrypted += decipher.final("utf8");
  
  return decrypted;
}

export interface Credential {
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

export interface InsertCredential {
  name: string;
  value: string; // Plain text - will be encrypted
  type: "password" | "username" | "api_key" | "other" | "login_pair";
  description?: string;
  clientName?: string;
  projectName?: string;
  // For login_pair type
  usernameValue?: string; // Plain text username - will be encrypted
  passwordValue?: string; // Plain text password - will be encrypted
}

class CredentialVault {
  /**
   * Store a credential (encrypts the value)
   */
  async createCredential(data: InsertCredential): Promise<Credential> {
    const id = `cred_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    
    const credentialData: any = {
      _id: id,
      name: data.name,
      value: encrypt(data.value), // Encrypt before storing
      type: data.type,
      description: data.description,
      clientName: data.clientName,
      projectName: data.projectName,
    };

    // Handle login_pair type with separate username and password
    if (data.type === "login_pair" && data.usernameValue && data.passwordValue) {
      credentialData.usernameValue = encrypt(data.usernameValue);
      credentialData.passwordValue = encrypt(data.passwordValue);
    }
    
    const credential = new CredentialModel(credentialData);
    
    await credential.save();
    console.log(`[Vault] Created credential: ${data.name} (${data.type})`);
    
    return {
      id: credential._id,
      name: credential.name,
      value: credential.value, // Still encrypted
      type: credential.type,
      description: credential.description,
      clientName: credential.clientName,
      projectName: credential.projectName,
      usernameValue: credential.usernameValue,
      passwordValue: credential.passwordValue,
      createdAt: credential.createdAt,
      updatedAt: credential.updatedAt,
    };
  }

  /**
   * Get a credential by ID (returns encrypted value)
   */
  async getCredential(id: string): Promise<Credential | undefined> {
    const cred = await CredentialModel.findById(id).lean();
    if (!cred) return undefined;

    return {
      id: cred._id,
      name: cred.name,
      value: cred.value, // Encrypted
      type: cred.type,
      description: cred.description,
      clientName: cred.clientName,
      projectName: cred.projectName,
      usernameValue: cred.usernameValue,
      passwordValue: cred.passwordValue,
      createdAt: cred.createdAt,
      updatedAt: cred.updatedAt,
    };
  }

  /**
   * Get all credentials with optional filtering (values remain encrypted)
   */
  async getAllCredentials(filter?: { clientName?: string; projectName?: string }): Promise<Credential[]> {
    const query: any = {};
    if (filter?.clientName) query.clientName = filter.clientName;
    if (filter?.projectName) query.projectName = filter.projectName;
    const creds = await CredentialModel.find(query).sort({ updatedAt: -1 }).lean();
    return creds.map((c) => ({
      id: c._id,
      name: c.name,
      value: c.value, // Encrypted
      type: c.type,
      description: c.description,
      clientName: c.clientName,
      projectName: c.projectName,
      usernameValue: c.usernameValue,
      passwordValue: c.passwordValue,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  }

  /**
   * Get decrypted username and password for a login_pair credential
   */
  async getLoginPair(id: string): Promise<{ username: string; password: string } | undefined> {
    const cred = await this.getCredential(id);
    if (!cred || cred.type !== "login_pair") return undefined;
    
    try {
      const username = cred.usernameValue ? decrypt(cred.usernameValue) : "";
      const password = cred.passwordValue ? decrypt(cred.passwordValue) : "";
      return { username, password };
    } catch (err) {
      console.error(`[Vault] Failed to decrypt login pair ${id}:`, err);
      return undefined;
    }
  }
  /**
   * Decrypt and return the plain text value of a credential
   */
  async getCredentialValue(id: string): Promise<string | undefined> {
    const cred = await this.getCredential(id);
    if (!cred) return undefined;
    
    try {
      return decrypt(cred.value);
    } catch (err) {
      console.error(`[Vault] Failed to decrypt credential ${id}:`, err);
      return undefined;
    }
  }

  /**
   * Update a credential
   */
  async updateCredential(id: string, updates: Partial<InsertCredential>): Promise<Credential | undefined> {
    const cred = await CredentialModel.findById(id);
    if (!cred) return undefined;
    
    if (updates.name !== undefined) cred.name = updates.name;
    if (updates.type !== undefined) cred.type = updates.type;
    if (updates.description !== undefined) cred.description = updates.description;
    if (updates.clientName !== undefined) cred.clientName = updates.clientName;
    if (updates.projectName !== undefined) cred.projectName = updates.projectName;
    if (updates.value !== undefined) {
      cred.value = encrypt(updates.value);
    }
    if (updates.usernameValue !== undefined) {
      cred.usernameValue = encrypt(updates.usernameValue);
    }
    if (updates.passwordValue !== undefined) {
      cred.passwordValue = encrypt(updates.passwordValue);
    }

    await cred.save();
    console.log(`[Vault] Updated credential: ${cred.name}`);

    return {
      id: cred._id,
      name: cred.name,
      value: cred.value, // Still encrypted
      type: cred.type,
      description: cred.description,
      clientName: cred.clientName,
      projectName: cred.projectName,
      usernameValue: cred.usernameValue,
      passwordValue: cred.passwordValue,
      createdAt: cred.createdAt,
      updatedAt: cred.updatedAt,
    };
  }

  /**
   * Delete a credential
   */
  async deleteCredential(id: string): Promise<boolean> {
    const result = await CredentialModel.deleteOne({ _id: id });
    const deleted = result.deletedCount > 0;
    if (deleted) {
      console.log(`[Vault] Deleted credential: ${id}`);
    }
    return deleted;
  }

  /**
   * Find credentials by name (fuzzy match)
   */
  async findCredentialsByName(name: string): Promise<Credential[]> {
    const creds = await CredentialModel.find({
      name: { $regex: name, $options: "i" },
    })
      .sort({ updatedAt: -1 })
      .lean();
    
    return creds.map((c) => ({
      id: c._id,
      name: c.name,
      value: c.value, // Encrypted
      type: c.type,
      description: c.description,
      usernameValue: c.usernameValue,
      passwordValue: c.passwordValue,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  }
}

export const vault = new CredentialVault();

