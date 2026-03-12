import { eq, desc, and, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, users, files, InsertFile, FileRecord } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// ===== FILE STORAGE HELPERS =====

export async function insertFile(file: InsertFile): Promise<FileRecord> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const result = await db.insert(files).values(file);
  const insertId = result[0].insertId;
  const rows = await db.select().from(files).where(eq(files.id, insertId)).limit(1);
  return rows[0];
}

export async function getFilesByUser(userId: number, folder?: string): Promise<FileRecord[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const conditions = [eq(files.userId, userId)];
  if (folder) {
    conditions.push(eq(files.folder, folder));
  }

  return db
    .select()
    .from(files)
    .where(and(...conditions))
    .orderBy(desc(files.createdAt));
}

export async function getFileById(fileId: number): Promise<FileRecord | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const rows = await db.select().from(files).where(eq(files.id, fileId)).limit(1);
  return rows[0];
}

export async function deleteFile(fileId: number, userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const result = await db
    .delete(files)
    .where(and(eq(files.id, fileId), eq(files.userId, userId)));
  return result[0].affectedRows > 0;
}

export async function updateFileDescription(fileId: number, userId: number, description: string): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const result = await db
    .update(files)
    .set({ description })
    .where(and(eq(files.id, fileId), eq(files.userId, userId)));
  return result[0].affectedRows > 0;
}

export async function getStorageStats(userId: number): Promise<{ totalFiles: number; totalBytes: number; folders: string[] }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const allFiles = await db
    .select()
    .from(files)
    .where(eq(files.userId, userId));

  const totalBytes = allFiles.reduce((sum, f) => sum + f.sizeBytes, 0);
  const folders = Array.from(new Set(allFiles.map(f => f.folder || "/")));

  return { totalFiles: allFiles.length, totalBytes, folders };
}
