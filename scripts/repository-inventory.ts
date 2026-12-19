
import fs from "node:fs";
import path from "node:path";

interface InventoryEntry {
  relativePath: string;
  type: "file" | "directory";
  sizeBytes?: number;
  extension?: string;
}

interface InventoryReport {
  generatedAt: string;
  repositoryRoot: string;
  totalFiles: number;
  totalDirectories: number;
  totalSizeBytes: number;
  entries: InventoryEntry[];
  missingExpectedFiles: string[];
  extensionCounts: Record<string, number>;
}

const ROOT = path.resolve(process.cwd());

const IGNORED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "coverage",
  ".next",
  ".turbo"
]);

const EXPECTED_FILES = [
  "package.json",
  "tsconfig.json",
  "README.md",
  ".env.example",
  ".gitignore",
  "database/schema.sql",
  "src/index.ts",
  "src/api/server.ts",
  "docs/ARCHITECTURE.md",
  "docs/SECURITY_MODEL.md",
  "docs/PRODUCTION_READINESS_ACCEPTANCE_CHECKLIST.md",
  "docs/FINAL_INTEGRATION_AUDIT_REPORT_TEMPLATE.md"
];

function scanDirectory(
  directory: string,
  entries: InventoryEntry[]
): void {
  const children = fs.readdirSync(directory, {
    withFileTypes: true
  });

  for (const child of children) {
    const absolutePath = path.join(directory, child.name);
    const relativePath = path.relative(ROOT, absolutePath);

    if (child.isDirectory()) {
      if (IGNORED_DIRECTORIES.has(child.name)) {
        continue;
      }

      entries.push({
        relativePath,
        type: "directory"
      });

      scanDirectory(absolutePath, entries);
      continue;
    }

    if (child.isFile()) {
      const stats = fs.statSync(absolutePath);

      entries.push({
        relativePath,
        type: "file",
        sizeBytes: stats.size,
        extension: path.extname(child.name).toLowerCase() || "[no extension]"
      });
    }
  }
}

function createInventory(): InventoryReport {
  const entries: InventoryEntry[] = [];

  scanDirectory(ROOT, entries);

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

  const existingPaths = new Set(
    files.map((file) => file.relativePath)
  );

  const missingExpectedFiles = EXPECTED_FILES.filter(
    (expectedPath) => !existingPaths.has(expectedPath)
  );

  return {
    generatedAt: new Date().toISOString(),
    repositoryRoot: ROOT,
    totalFiles: files.length,
    totalDirectories: directories.length,
    totalSizeBytes: files.reduce(
      (total, file) => total + (file.sizeBytes ?? 0),
      0
    ),
    entries: entries.sort((a, b) =>
      a.relativePath.localeCompare(b.relativePath)
    ),
    missingExpectedFiles,
    extensionCounts
  };
}

function main(): void {
  try {
    const report = createInventory();

    const outputDirectory = path.join(ROOT, "reports");

    fs.mkdirSync(outputDirectory, {
      recursive: true
    });

    const outputPath = path.join(
      outputDirectory,
      "repository-inventory.json"
    );

    fs.writeFileSync(
      outputPath,
      JSON.stringify(report, null, 2),
      "utf8"
    );

    console.log("Repository inventory completed.");
    console.log(`Files: ${report.totalFiles}`);
    console.log(`Directories: ${report.totalDirectories}`);
    console.log(`Total bytes: ${report.totalSizeBytes}`);
    console.log(`Missing expected files: ${report.missingExpectedFiles.length}`);
    console.log(`Report: ${outputPath}`);

    if (report.missingExpectedFiles.length > 0) {
      console.warn("\nMissing expected files:");

      for (const missing of report.missingExpectedFiles) {
        console.warn(`- ${missing}`);
      }

      process.exitCode = 1;
    }
  } catch (error) {
    console.error("Repository inventory failed:", error);
    process.exitCode = 1;
  }
}

main();
