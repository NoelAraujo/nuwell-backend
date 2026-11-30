import fs from "fs/promises";
import path from "path";

export const LOCAL_UPLOAD_DIR = "/tmp/nuwell-uploads";

export async function listLocalUploadFileKeys(
  rootDir = LOCAL_UPLOAD_DIR,
  currentDir = rootDir,
) {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  const fileKeys = [];

  for (const entry of entries) {
    const entryPath = path.join(currentDir, entry.name);

    if (entry.isDirectory()) {
      fileKeys.push(...(await listLocalUploadFileKeys(rootDir, entryPath)));
      continue;
    }

    if (entry.isFile()) {
      fileKeys.push(
        path.relative(rootDir, entryPath).split(path.sep).join("/"),
      );
    }
  }

  return fileKeys;
}
