
import {
  createHash,
  randomUUID
} from "node:crypto";
import {
  createReadStream,
  createWriteStream
} from "node:fs";
import {
  mkdir,
  readdir,
  stat,
  unlink
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";

export type BackupStatus =
  | "STARTED"
  | "COMPLETED"
  | "FAILED"
  | "VERIFIED"
  | "EXPIRED";

export interface BackupConfiguration {
  backupDirectory: string;
  databaseHost: string;
  databasePort: number;
  databaseName: string;
  databaseUser: string;
  retentionDays: number;
  maximumBackupCount: number;
  pgDumpExecutable?: string;
  pgRestoreExecutable?: string;
  commandTimeoutMs?: number;
}

export interface BackupRecord {
  id: string;
  filename: string;
  filePath: string;
  databaseName: string;
  status: BackupStatus;
  sizeBytes: number;
  sha256: string | null;
  startedAt: Date;
  completedAt: Date | null;
  verifiedAt: Date | null;
  errorMessage: string | null;
}

export interface BackupMetadata {
  id: string;
  filename: string;
  databaseName: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  format: "CUSTOM";
}

export interface BackupRepository {
  save(record: BackupRecord): Promise<void>;
  update(
    id: string,
    changes: Partial<BackupRecord>
  ): Promise<void>;
  list(): Promise<BackupRecord[]>;
}

export interface BackupLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

export class BackupError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_CONFIGURATION"
      | "COMMAND_FAILED"
      | "TIMEOUT"
      | "FILE_ERROR"
      | "INTEGRITY_FAILURE"
      | "RETENTION_FAILURE"
  ) {
    super(message);
    this.name = "BackupError";
  }
}

const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

function validateConfiguration(
  config: BackupConfiguration
): void {
  if (!config.backupDirectory.trim()) {
    throw new BackupError(
      "Backup directory is required.",
      "INVALID_CONFIGURATION"
    );
  }

  if (!config.databaseHost.trim()) {
    throw new BackupError(
      "Database host is required.",
      "INVALID_CONFIGURATION"
    );
  }

  if (
    !Number.isInteger(config.databasePort) ||
    config.databasePort < 1 ||
    config.databasePort > 65535
  ) {
    throw new BackupError(
      "Database port is invalid.",
      "INVALID_CONFIGURATION"
    );
  }

  if (
    !config.databaseName.trim() ||
    !config.databaseUser.trim()
  ) {
    throw new BackupError(
      "Database name and user are required.",
      "INVALID_CONFIGURATION"
    );
  }

  if (
    !Number.isInteger(config.retentionDays) ||
    config.retentionDays < 1
  ) {
    throw new BackupError(
      "Retention days must be a positive integer.",
      "INVALID_CONFIGURATION"
    );
  }

  if (
    !Number.isInteger(config.maximumBackupCount) ||
    config.maximumBackupCount < 1
  ) {
    throw new BackupError(
      "Maximum backup count must be positive.",
      "INVALID_CONFIGURATION"
    );
  }
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);

    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

function safeFilename(filename: string): boolean {
  return (
    filename === basename(filename) &&
    /^[a-zA-Z0-9._-]+\.dump$/.test(filename)
  );
}

export class DatabaseBackupManager {
  private readonly backupDirectory: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: BackupConfiguration,
    private readonly repository: BackupRepository,
    private readonly logger: BackupLogger
  ) {
    validateConfiguration(config);

    this.backupDirectory = resolve(config.backupDirectory);
    this.timeoutMs =
      config.commandTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /**
   * Creates a PostgreSQL custom-format backup.
   *
   * The PGPASSWORD environment variable is passed only to the child process.
   * Supply it through the runtime environment or a secrets manager.
   */
  async createBackup(): Promise<BackupRecord> {
    await mkdir(this.backupDirectory, {
      recursive: true,
      mode: 0o700
    });

    const id = randomUUID();
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-");

    const filename = `beast3-${this.config.databaseName}-${timestamp}-${id}.dump`;
    const filePath = join(this.backupDirectory, filename);
    const temporaryPath = `${filePath}.partial`;

    const record: BackupRecord = {
      id,
      filename,
      filePath,
      databaseName: this.config.databaseName,
      status: "STARTED",
      sizeBytes: 0,
      sha256: null,
      startedAt: new Date(),
      completedAt: null,
      verifiedAt: null,
      errorMessage: null
    };

    await this.repository.save(record);

    try {
      await this.runPgDump(temporaryPath);

      const fileStats = await stat(temporaryPath);

      if (!fileStats.isFile() || fileStats.size === 0) {
        throw new BackupError(
          "Backup file is empty or invalid.",
          "FILE_ERROR"
        );
      }

      const digest = await sha256File(temporaryPath);

      const finalPath = resolve(filePath);

      // Both paths are in the same directory so rename is atomic on
      // ordinary local filesystems.
      const { rename } = await import("node:fs/promises");
      await rename(temporaryPath, finalPath);

      record.status = "COMPLETED";
      record.sizeBytes = fileStats.size;
      record.sha256 = digest;
      record.completedAt = new Date();

      await this.repository.update(id, {
        status: record.status,
        sizeBytes: record.sizeBytes,
        sha256: record.sha256,
        completedAt: record.completedAt
      });

      this.logger.info("Database backup completed.", {
        backupId: id,
        filename,
        sizeBytes: record.sizeBytes,
        sha256: digest
      });

      return record;
    } catch (error) {
      record.status = "FAILED";
      record.errorMessage =
        error instanceof Error
          ? error.message.slice(0, 500)
          : "Unknown backup failure";

      await this.repository.update(id, {
        status: "FAILED",
        errorMessage: record.errorMessage
      });

      await unlink(temporaryPath).catch(() => undefined);

      this.logger.error("Database backup failed.", {
        backupId: id,
        error: record.errorMessage
      });

      throw error instanceof BackupError
        ? error
        : new BackupError(
            "Database backup failed.",
            "COMMAND_FAILED"
          );
    }
  }

  private async runPgDump(outputPath: string): Promise<void> {
    const executable = this.config.pgDumpExecutable ?? "pg_dump";

    const args = [
      "--host", this.config.databaseHost,
      "--port", String(this.config.databasePort),
      "--username", this.config.databaseUser,
      "--dbname", this.config.databaseName,
      "--format", "custom",
      "--no-password",
      "--file", outputPath
    ];

    await this.runCommand(executable, args);
  }

  /**
   * Runs a backup verification by comparing the stored SHA-256 digest.
   *
   * This checks file integrity, not whether the database can be restored.
   * A separate isolated restore test is required for recovery readiness.
   */
  async verifyBackup(backupId: string): Promise<BackupRecord> {
    const id = backupId.trim();

    if (!id) {
      throw new BackupError(
        "Backup ID is required.",
        "INVALID_CONFIGURATION"
      );
    }

    const record = (await this.repository.list()).find(
      (item) => item.id === id
    );

    if (!record) {
      throw new BackupError(
        "Backup record was not found.",
        "FILE_ERROR"
      );
    }

    if (
      !record.sha256 ||
      !SHA256_PATTERN.test(record.sha256) ||
      !safeFilename(record.filename)
    ) {
      throw new BackupError(
        "Backup metadata is incomplete or invalid.",
        "INTEGRITY_FAILURE"
      );
    }

    const expectedPath = resolve(
      this.backupDirectory,
      record.filename
    );

    if (resolve(record.filePath) !== expectedPath) {
      throw new BackupError(
        "Backup path does not match the configured backup directory.",
        "INTEGRITY_FAILURE"
      );
    }

    const fileStats = await stat(expectedPath).catch(() => null);

    if (!fileStats || !fileStats.isFile()) {
      throw new BackupError(
        "Backup file is missing.",
        "FILE_ERROR"
      );
    }

    const actualHash = await sha256File(expectedPath);

    if (actualHash !== record.sha256) {
      throw new BackupError(
        "Backup SHA-256 verification failed.",
        "INTEGRITY_FAILURE"
      );
    }

    await this.repository.update(id, {
      status: "VERIFIED",
      verifiedAt: new Date()
    });

    record.status = "VERIFIED";
    record.verifiedAt = new Date();

    this.logger.info("Database backup integrity verified.", {
      backupId: id,
      filename: record.filename
    });

    return record;
  }

  /**
   * Removes expired backup files and records.
   *
   * The repository must retain an audit trail of deletions. This method
   * must not be exposed as an unauthenticated public API operation.
   */
  async enforceRetention(): Promise<number> {
    const records = await this.repository.list();
    const now = Date.now();
    const retentionMs =
      this.config.retentionDays * 24 * 60 * 60 * 1000;

    const ordered = [...records].sort(
      (a, b) => b.startedAt.getTime() - a.startedAt.getTime()
    );

    const expiredByAge = ordered.filter(
      (record) =>
        now - record.startedAt.getTime() > retentionMs
    );

    const expiredByCount = ordered.slice(
      this.config.maximumBackupCount
    );

    const removalIds = new Set([
      ...expiredByAge.map((record) => record.id),
      ...expiredByCount.map((record) => record.id)
    ]);

    let removed = 0;

    for (const record of records) {
      if (!removalIds.has(record.id)) {
        continue;
      }

      if (!safeFilename(record.filename)) {
        this.logger.warn("Skipping unsafe backup filename.", {
          backupId: record.id
        });
        continue;
      }

      const expectedPath = resolve(
        this.backupDirectory,
        record.filename
      );

      if (resolve(record.filePath) !== expectedPath) {
        this.logger.warn("Skipping backup outside configured directory.", {
          backupId: record.id
        });
        continue;
      }

      await unlink(expectedPath).catch((error: unknown) => {
        this.logger.warn("Unable to remove expired backup file.", {
          backupId: record.id,
          error: error instanceof Error ? error.message : "Unknown error"
        });
      });

      await this.repository.update(record.id, {
        status: "EXPIRED"
      });

      removed++;
    }

    return removed;
  }

  /**
   * Executes a child process without a shell.
   * Avoids shell interpolation and passes credentials through the
   * child-process environment rather than command-line arguments.
   */
  private async runCommand(
    executable: string,
    args: string[]
  ): Promise<void> {
    await new Promise<void>((resolveCommand, rejectCommand) => {
      const child = spawn(executable, args, {
        shell: false,
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...process.env
        }
      });

      let stderr = "";
      let settled = false;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);

        if (error) {
          rejectCommand(error);
        } else {
          resolveCommand();
        }
      };

      child.stderr.on("data", (chunk: Buffer) => {
        // Limit retained output to avoid unbounded memory growth.
        stderr = (stderr + chunk.toString()).slice(-4000);
      });

      child.on("error", (error) => {
        finish(
          new BackupError(
            `Unable to start backup command: ${error.message}`,
            "COMMAND_FAILED"
          )
        );
      });

      child.on("close", (code) => {
        if (code !== 0) {
          finish(
            new BackupError(
              `Backup command exited with code ${code}. ${stderr}`,
              "COMMAND_FAILED"
            )
          );
          return;
        }

        finish();
      });

      const timeout = setTimeout(() => {
        child.kill("SIGTERM");

        const forceKill = setTimeout(() => {
          if (!child.killed) {
            child.kill("SIGKILL");
          }
        }, 5000);

        forceKill.unref();

        finish(
          new BackupError(
            "Backup command timed out.",
            "TIMEOUT"
          )
        );
      }, this.timeoutMs);

      timeout.unref();
    });
  }
}
