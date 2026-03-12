import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { storagePut } from "./storage";
import { insertFile, getFilesByUser, getFileById, deleteFile, updateFileDescription, getStorageStats } from "./db";
import { z } from "zod";
import { nanoid } from "nanoid";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  files: router({
    /** List all files for the current user, optionally filtered by folder */
    list: protectedProcedure
      .input(z.object({ folder: z.string().optional() }).optional())
      .query(async ({ ctx, input }) => {
        return getFilesByUser(ctx.user.id, input?.folder);
      }),

    /** Get a single file by ID (must belong to current user) */
    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        const file = await getFileById(input.id);
        if (!file || file.userId !== ctx.user.id) {
          return null;
        }
        return file;
      }),

    /** Upload a file — accepts base64-encoded content from the client */
    upload: protectedProcedure
      .input(z.object({
        filename: z.string().min(1).max(512),
        mimeType: z.string().min(1).max(128),
        base64Data: z.string(),
        folder: z.string().max(256).default("/"),
        description: z.string().max(2048).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Decode base64 to buffer
        const buffer = Buffer.from(input.base64Data, "base64");
        const sizeBytes = buffer.length;

        // 10MB limit
        if (sizeBytes > 10 * 1024 * 1024) {
          throw new Error("File size exceeds 10MB limit");
        }

        // Build a non-enumerable S3 key with random suffix
        const ext = input.filename.includes(".") ? input.filename.split(".").pop() : "";
        const safeFilename = input.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
        const fileKey = `${ctx.user.id}-files/${safeFilename}-${nanoid(12)}${ext ? `.${ext}` : ""}`;

        // Upload to S3
        const { url } = await storagePut(fileKey, buffer, input.mimeType);

        // Save metadata to database
        const fileRecord = await insertFile({
          userId: ctx.user.id,
          filename: input.filename,
          mimeType: input.mimeType,
          sizeBytes,
          fileKey,
          url,
          folder: input.folder,
          description: input.description ?? null,
        });

        return fileRecord;
      }),

    /** Delete a file (must belong to current user) */
    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const deleted = await deleteFile(input.id, ctx.user.id);
        return { success: deleted };
      }),

    /** Update file description */
    updateDescription: protectedProcedure
      .input(z.object({
        id: z.number(),
        description: z.string().max(2048),
      }))
      .mutation(async ({ ctx, input }) => {
        const updated = await updateFileDescription(input.id, ctx.user.id, input.description);
        return { success: updated };
      }),

    /** Get storage stats for the current user */
    stats: protectedProcedure
      .query(async ({ ctx }) => {
        return getStorageStats(ctx.user.id);
      }),
  }),
});

export type AppRouter = typeof appRouter;
