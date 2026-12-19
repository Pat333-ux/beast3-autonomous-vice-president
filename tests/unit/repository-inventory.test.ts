
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories: string[] = [];

function createTemporaryRepository(): string {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "beast3-inventory-test-")
  );

  temporaryDirectories.push(root);

  return root;
}

function writeFile(
  root: string,
  relativePath: string,
  content = "test content"
): void {
  const absolutePath = path.join(root, relativePath);

  fs.mkdirSync(path.dirname(absolutePath), {
    recursive: true
  });

  fs.writeFileSync(absolutePath, content, "utf8");
}

function collectInventory(root: string): {
  files: string[];
  directories: string[];
  totalSizeBytes: number;
  extensionCounts: Record<string, number>;
} {
  const files: string[] = [];
  const directories: string[] = [];
  const ignored = new Set([
    ".git",
    "node_modules",
    "dist",
    "coverage",
    ".next",
    ".turbo"
  ]);

  function walk(directory: string): void {
    for (const entry of fs.readdirSync(directory, {
      withFileTypes: true
    })) {
      const absolutePath = path.join(directory, entry.name);
      const relativePath = path.relative(root, absolutePath);

      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue;

        directories.push(relativePath);
        walk(absolutePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  }

  walk(root);

  const extensionCounts: Record<string, number> = {};
  let totalSizeBytes = 0;

  for (const relativePath of files) {
    const absolutePath = path.join(root, relativePath);
    const extension =
      path.extname(relativePath).toLowerCase() || "[no extension]";

    extensionCounts[extension] =
      (extensionCounts[extension] ?? 0) + 1;

    totalSizeBytes += fs.statSync(absolutePath).size;
  }

  return {
    files,
    directories,
    totalSizeBytes,
    extensionCounts
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, {
      recursive: true,
      force: true
    });
  }
});

describe("Repository inventory behavior", () => {
  it("counts files in nested directories", () => {
    const root = createTemporaryRepository();

    writeFile(root, "src/index.ts");
    writeFile(root, "src/api/server.ts");
    writeFile(root, "README.md");

    const result = collectInventory(root);

    expect(result.files).toHaveLength(3);
    expect(result.files).toContain("src/index.ts");
    expect(result.files).toContain("src/api/server.ts");
    expect(result.files).toContain("README.md");
  });

  it("records discovered directories", () => {
    const root = createTemporaryRepository();

    writeFile(root, "src/governance/policy.ts");

    const result = collectInventory(root);

    expect(result.directories).toContain("src");
    expect(result.directories).toContain(
      path.join("src", "governance")
    );
  });

  it("excludes generated and dependency directories", () => {
    const root = createTemporaryRepository();

    writeFile(root, "src/index.ts");
    writeFile(root, "node_modules/example/index.js");
    writeFile(root, "dist/output.js");
    writeFile(root, "coverage/report.json");

    const result = collectInventory(root);

    expect(result.files).toEqual(["src/index.ts"]);
  });

  it("calculates total file size", () => {
    const root = createTemporaryRepository();

    writeFile(root, "a.txt", "12345");
    writeFile(root, "b.txt", "123");

    const result = collectInventory(root);

    expect(result.totalSizeBytes).toBe(8);
  });

  it("groups files by extension", () => {
    const root = createTemporaryRepository();

    writeFile(root, "src/first.ts");
    writeFile(root, "src/second.ts");
    writeFile(root, "docs/guide.md");
    writeFile(root, "LICENSE");

    const result = collectInventory(root);

    expect(result.extensionCounts[".ts"]).toBe(2);
    expect(result.extensionCounts[".md"]).toBe(1);
    expect(result.extensionCounts["[no extension]"]).toBe(1);
  });

  it("returns an empty inventory for an empty repository", () => {
    const root = createTemporaryRepository();

    const result = collectInventory(root);

    expect(result.files).toHaveLength(0);
    expect(result.directories).toHaveLength(0);
    expect(result.totalSizeBytes).toBe(0);
  });
});
