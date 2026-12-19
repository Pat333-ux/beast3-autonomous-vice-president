
import fs from "node:fs";
import path from "node:path";

export type RepositoryEntryType = "file" | "directory";

export interface RepositoryEntry {
  relativePath: string;
  type: RepositoryEntryType;
  sizeBytes?: number;
  extension?: string;
}

export interface RepositoryInventory {
  root: string;
  generatedAt: string;
  totalFiles: number;
  totalDirectories: number;
  totalSizeBytes: number;
  entries: RepositoryEntry[];
  extensionCounts: Record<string, number>;
  missingExpectedFiles: string[];
}

export interface RepositoryValidatorOptions {
  ignoredDirectories?: string[];
  expectedFiles?: string[];
}

const DEFAULT_IGNORED_DIRECTORIES = [
  ".git",
  "node_modules",
  "dist",
  "coverage",
  ".next",
  ".turbo"
];

function normalizeRelativePath(value: string): string {
  return value.split(path.sep).join("/");
}

export function inspectRepository(
  rootDirectory: string,
  options: RepositoryValidatorOptions = {}
): RepositoryInventory {
  const root = path.resolve(rootDirectory);

  if (!fs.existsSync(root)) {
    throw new Error(`Repository directory does not exist: ${root}`);
  }

  if (!fs.statSync(root).isDirectory()) {
    throw new Error(`Repository path is not a directory: ${root}`);
  }

  const ignoredDirectories = new Set(
    options.ignoredDirectories ?? DEFAULT_IGNORED_DIRECTORIES
  );

  const entries: RepositoryEntry[] = [];

  function scan(directory: string): void {
    const children = fs.readdirSync(directory, {
      withFileTypes: true
    });

    for (const child of children) {
      const absolutePath = path.join(directory, child.name);
      const relativePath = normalizeRelativePath(
        path.relative(root, absolutePath)
      );

      if (child.isSymbolicLink()) {
        continue;
      }

      if (child.isDirectory()) {
        if (ignoredDirectories.has(child.name)) {
          continue;
        }

        entries.push({
          relativePath,
          type: "directory"
        });

        scan(absolutePath);
        continue;
      }

      if (child.isFile()) {
        const stats = fs.statSync(absolutePath);

        entries.push({
          relativePath,
          type: "file",
          sizeBytes: stats.size,
          extension:
            path.extname(child.name).toLowerCase() || "[no extension]"
        });
      }
    }
  }

  scan(root);

  entries.sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath)
  );

  const files = entries.filter(
    (entry) => entry.type === "file"
  );

  const directories = entries.filter(
    (entry) => entry.type === "directory"
  );

  const extensionCounts: Record<string, number> = {};

  for (const file of files) {
    const extension = file.extension ?? "[unknown]";

    extensionCounts[extension] =
      (extensionCounts[extension] ?? 0) + 1;
  }

  const existingFiles = new Set(
    files.map((file) => file.relativePath)
  );

  const expectedFiles = options.expectedFiles ?? [];

  const missingExpectedFiles = expectedFiles
    .map(normalizeRelativePath)
    .filter((expected) => !existingFiles.has(expected));

  return {
    root,
    generatedAt: new Date().toISOString(),
    totalFiles: files.length,
    totalDirectories: directories.length,
    totalSizeBytes: files.reduce(
      (total, file) => total + (file.sizeBytes ?? 0),
      0
    ),
    entries,
    extensionCounts,
    missingExpectedFiles
  };
}
