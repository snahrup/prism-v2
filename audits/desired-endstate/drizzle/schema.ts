import { int, bigint, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * File storage metadata table.
 * Actual file bytes live in S3; this table tracks metadata for querying/authorization.
 */
export const files = mysqlTable("files", {
  id: int("id").autoincrement().primaryKey(),
  /** The user who uploaded this file */
  userId: int("userId").notNull(),
  /** Original filename as uploaded by the user */
  filename: varchar("filename", { length: 512 }).notNull(),
  /** MIME type (e.g. image/png, application/pdf) */
  mimeType: varchar("mimeType", { length: 128 }).notNull(),
  /** File size in bytes */
  sizeBytes: bigint("sizeBytes", { mode: "number" }).notNull(),
  /** S3 object key for retrieval */
  fileKey: varchar("fileKey", { length: 1024 }).notNull(),
  /** Public URL returned by S3 after upload */
  url: text("url").notNull(),
  /** Optional folder/category for organization */
  folder: varchar("folder", { length: 256 }).default("/"),
  /** Optional description or notes */
  description: text("description"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FileRecord = typeof files.$inferSelect;
export type InsertFile = typeof files.$inferInsert;
