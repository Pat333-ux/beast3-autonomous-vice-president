
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterEach,
  describe,
  expect,
  it
} from "vitest";

import {
  inspectRepository
} from "../../src/validation/repository-validator";

const temporaryDirectories: string[] = [];

function createRepository(): string {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "beast3-validator-test-")
  );

  temporaryDirectories.push(root);

  return root;
}

function createFile(
  root: string,
  relativePath: string,
  content = "test"
): void {
  const destination = path.join(root, relativePath);

  fs.mkdirSync(path.dirname(destination), {
    recursive: true
  });

  fs.writeFileSync(destination, content, "utf8");
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, {
      recursive: true,
      force: true
    });
  }
});

describe("Repository validator", () => {
  it("discovers nested files and directories", () => {
    const root = createRepository();

    createFile(root, "src/index.ts");
    createFile(root, "src/governance/policy.ts");

    const result = inspectRepository(root);

    expect(result.totalFiles).toBe(2);
    expect(result.totalDirectories).toBe(2);

    expect(
      result.entries.some(
        (entry) => entry.relativePath === "src/index.ts"
      )
    ).toBe(true);

    expect(
      result.entries.some(
        (entry) =>
          entry.relativePath === "src/governance"
          && entry.type === "directory"
      )
    ).toBe(true);
  });

  it("ignores configured directories", () => {
    const root = createRepository();

    createFile(root, "src/index.ts");
    createFile(root, "node_modules/example/index.js");
    createFile(root, "generated/output.js");

    const result = inspectRepository(root, {
      ignoredDirectories: [
        "node_modules",
        "generated"
      ]
    });

    expect(result.totalFiles).toBe(1);
    expect(result.entries).toHaveLength(1);
  });

  it("uses default ignored directories", () => {
    const root = createRepository();

    createFile(root, "src/index.ts");
    createFile(root, "node_modules/package/index.js");
    createFile(root, "dist/index.js");

    const result = inspectRepository(root);

    expect(result.totalFiles).toBe(1);
    expect(
      result.entries.some(
        (entry) => entry.relativePath.startsWith("node_modules/")
      )
    ).toBe(false);
  });

  it("identifies missing expected files", () => {
    const root = createRepository();

    createFile(root, "package.json");

    const result = inspectRepository(root, {
      expectedFiles: [
        "package.json",
        "src/index.ts",
        "README.md"
      ]
    });

    expect(result.missingExpectedFiles).toEqual([
      "src/index.ts",
      "README.md"
    ]);
  });

  it("calculates total file size", () => {
    const root = createRepository();

    createFile(root, "first.txt", "12345");
    createFile(root, "second.txt", "123");

    const result = inspectRepository(root);

    expect(result.totalSizeBytes).toBe(8);
  });

  it("counts extensions", () => {
    const root = createRepository();

    createFile(root, "first.ts");
    createFile(root, "second.ts");
    createFile(root, "guide.md");
    createFile(root, "LICENSE");

    const result = inspectRepository(root);

    expect(result.extensionCounts[".ts"]).toBe(2);
    expect(result.extensionCounts[".md"]).toBe(1);
    expect(result.extensionCounts["[no extension]"]).toBe(1);
  });

  it("skips symbolic links", () => {
    const root = createRepository();

    createFile(root, "src/index.ts");

    const linkedFile = path.join(root, "linked-file.ts");

    try {
      fs.symlinkSync(
        path.join(root, "src/index.ts"),
        linkedFile
      );
    } catch {
      return;
    }

    const result = inspectRepository(root);

    expect(result.totalFiles).toBe(1);
    expect(
      result.entries.some(
        (entry) => entry.relativePath === "linked-file.ts"
      )
    ).toBe(false);
  });

  it("rejects a nonexistent repository path", () => {
    const root = createRepository();
    const missing = path.join(root, "does-not-exist");

    expect(() => inspectRepository(missing)).toThrow(
      "Repository directory does not exist"
    );
  });

  it("rejects a file instead of a directory", () => {
    const root = createRepository();

    createFile(root, "not-a-directory.txt");

    expect(() =>
      inspectRepository(
        path.join(root, "not-a-directory.txt")
      )
    ).toThrow("Repository path is not a directory");
  });

  it("returns a generation timestamp", () => {
    const root = createRepository();

    const result = inspectRepository(root);

    expect(
      Number.isNaN(Date.parse(result.generatedAt))
    ).toBe(false);
  });
});
