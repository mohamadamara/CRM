import fs from "node:fs/promises";
import path from "node:path";

/**
 * Private file storage. Files are never served directly: downloads go through an authenticated route that
 * checks access with Row Level Security first. The local-disk adapter is the default; another adapter
 * (S3, Supabase Storage, R2) can implement the same interface without touching the documents module.
 */
export interface FileStorage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

class LocalDiskStorage implements FileStorage {
  constructor(private readonly root: string) {}

  private resolve(key: string) {
    if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(key)) throw new Error("Invalid storage key");
    const full = path.resolve(/*turbopackIgnore: true*/ this.root, key);
    if (!full.startsWith(path.resolve(/*turbopackIgnore: true*/ this.root) + path.sep)) throw new Error("Invalid storage path");
    return full;
  }

  async put(key: string, data: Buffer) {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data, { flag: "wx" });
  }

  async get(key: string) {
    return fs.readFile(this.resolve(key));
  }

  async remove(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }
}

let instance: FileStorage | null = null;

export function storage(): FileStorage {
  instance ??= new LocalDiskStorage(path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR || "./storage"));
  return instance;
}
