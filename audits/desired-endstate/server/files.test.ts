import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

// Mock the storage module
vi.mock("./storage", () => ({
  storagePut: vi.fn().mockResolvedValue({
    key: "1-files/test-file-abc123.png",
    url: "https://cdn.example.com/1-files/test-file-abc123.png",
  }),
}));

// Mock the db module
vi.mock("./db", () => {
  const files: any[] = [];
  let nextId = 1;

  return {
    insertFile: vi.fn().mockImplementation(async (file: any) => {
      const record = { ...file, id: nextId++, createdAt: new Date(), updatedAt: new Date() };
      files.push(record);
      return record;
    }),
    getFilesByUser: vi.fn().mockImplementation(async (userId: number, folder?: string) => {
      return files.filter(f => f.userId === userId && (!folder || f.folder === folder));
    }),
    getFileById: vi.fn().mockImplementation(async (fileId: number) => {
      return files.find(f => f.id === fileId) || undefined;
    }),
    deleteFile: vi.fn().mockImplementation(async (fileId: number, userId: number) => {
      const idx = files.findIndex(f => f.id === fileId && f.userId === userId);
      if (idx >= 0) { files.splice(idx, 1); return true; }
      return false;
    }),
    updateFileDescription: vi.fn().mockImplementation(async (fileId: number, userId: number, description: string) => {
      const file = files.find(f => f.id === fileId && f.userId === userId);
      if (file) { file.description = description; return true; }
      return false;
    }),
    getStorageStats: vi.fn().mockImplementation(async (userId: number) => {
      const userFiles = files.filter(f => f.userId === userId);
      return {
        totalFiles: userFiles.length,
        totalBytes: userFiles.reduce((sum: number, f: any) => sum + f.sizeBytes, 0),
        folders: Array.from(new Set(userFiles.map((f: any) => f.folder || "/"))),
      };
    }),
  };
});

function createAuthContext(userId = 1): TrpcContext {
  const user: AuthenticatedUser = {
    id: userId,
    openId: `user-${userId}`,
    email: `user${userId}@example.com`,
    name: `User ${userId}`,
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

function createUnauthContext(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

describe("files router", () => {
  describe("files.upload", () => {
    it("uploads a file and returns the record", async () => {
      const ctx = createAuthContext();
      const caller = appRouter.createCaller(ctx);

      // Small base64 PNG (1x1 pixel)
      const base64Data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

      const result = await caller.files.upload({
        filename: "test.png",
        mimeType: "image/png",
        base64Data,
        folder: "/",
      });

      expect(result).toBeDefined();
      expect(result.filename).toBe("test.png");
      expect(result.mimeType).toBe("image/png");
      expect(result.userId).toBe(1);
      expect(result.url).toContain("https://");
      expect(result.id).toBeGreaterThan(0);
    });

    it("rejects unauthenticated upload", async () => {
      const ctx = createUnauthContext();
      const caller = appRouter.createCaller(ctx);

      await expect(
        caller.files.upload({
          filename: "test.png",
          mimeType: "image/png",
          base64Data: "dGVzdA==",
          folder: "/",
        })
      ).rejects.toThrow();
    });
  });

  describe("files.list", () => {
    it("lists files for the current user", async () => {
      const ctx = createAuthContext();
      const caller = appRouter.createCaller(ctx);

      const result = await caller.files.list();
      expect(Array.isArray(result)).toBe(true);
    });

    it("rejects unauthenticated list", async () => {
      const ctx = createUnauthContext();
      const caller = appRouter.createCaller(ctx);

      await expect(caller.files.list()).rejects.toThrow();
    });
  });

  describe("files.delete", () => {
    it("deletes a file and returns success", async () => {
      const ctx = createAuthContext();
      const caller = appRouter.createCaller(ctx);

      // Upload first
      const file = await caller.files.upload({
        filename: "to-delete.txt",
        mimeType: "text/plain",
        base64Data: "dGVzdA==",
        folder: "/",
      });

      const result = await caller.files.delete({ id: file.id });
      expect(result.success).toBe(true);
    });

    it("rejects unauthenticated delete", async () => {
      const ctx = createUnauthContext();
      const caller = appRouter.createCaller(ctx);

      await expect(caller.files.delete({ id: 1 })).rejects.toThrow();
    });
  });

  describe("files.stats", () => {
    it("returns storage stats for the current user", async () => {
      const ctx = createAuthContext();
      const caller = appRouter.createCaller(ctx);

      const result = await caller.files.stats();
      expect(result).toHaveProperty("totalFiles");
      expect(result).toHaveProperty("totalBytes");
      expect(result).toHaveProperty("folders");
      expect(typeof result.totalFiles).toBe("number");
      expect(typeof result.totalBytes).toBe("number");
      expect(Array.isArray(result.folders)).toBe(true);
    });

    it("rejects unauthenticated stats", async () => {
      const ctx = createUnauthContext();
      const caller = appRouter.createCaller(ctx);

      await expect(caller.files.stats()).rejects.toThrow();
    });
  });

  describe("files.updateDescription", () => {
    it("updates file description", async () => {
      const ctx = createAuthContext();
      const caller = appRouter.createCaller(ctx);

      // Upload first
      const file = await caller.files.upload({
        filename: "describe-me.txt",
        mimeType: "text/plain",
        base64Data: "dGVzdA==",
        folder: "/",
      });

      const result = await caller.files.updateDescription({
        id: file.id,
        description: "Updated description",
      });
      expect(result.success).toBe(true);
    });
  });
});
