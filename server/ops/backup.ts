import fs from 'fs';
import path from 'path';
import { logger } from './logger.ts';

export interface BackupSnapshotInfo {
  id: string;
  createdAt: string;
  files: string[];
  totalBytes: number;
}

/**
 * Atomically writes JSON to disk via temp file + `.bak` backup + rename so crashes
 * never leave truncated/corrupted data files.
 */
export function writeJsonAtomic(filePath: string, data: unknown, mode?: number) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  const bakPath = `${filePath}.bak`;
  const serialized = JSON.stringify(data);

  try {
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', ...(mode ? { mode } : {}) });
    if (fs.existsSync(filePath)) {
      try {
        fs.copyFileSync(filePath, bakPath);
      } catch {
        // non-fatal backup copy error
      }
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

/**
 * Reads JSON with automatic rollback to `.bak` if the primary file is corrupted.
 */
export function readJsonWithRollback<T>(filePath: string, fallback: T): T {
  const parseFile = (target: string): { ok: boolean; data?: T } => {
    try {
      if (!fs.existsSync(target)) return { ok: false };
      const raw = fs.readFileSync(target, 'utf8');
      return { ok: true, data: JSON.parse(raw) as T };
    } catch {
      return { ok: false };
    }
  };

  const primary = parseFile(filePath);
  if (primary.ok) return primary.data as T;

  const bakPath = `${filePath}.bak`;
  const backup = parseFile(bakPath);
  if (backup.ok) {
    logger.warn('json_store_auto_rolled_back_from_bak', { file: path.basename(filePath) });
    try {
      fs.copyFileSync(bakPath, filePath);
    } catch {
      // ignore restore copy error
    }
    return backup.data as T;
  }

  return fallback;
}

export class BackupManager {
  private readonly dataDir: string;
  private readonly backupsDir: string;
  private readonly retentionCount: number;
  private timer: NodeJS.Timeout | null = null;
  private lastBackup: BackupSnapshotInfo | null = null;

  constructor(dataDir: string, retentionCount = 12) {
    this.dataDir = dataDir;
    this.backupsDir = path.join(dataDir, 'backups');
    this.retentionCount = Math.max(2, retentionCount);
  }

  createSnapshot(reason = 'scheduled'): BackupSnapshotInfo {
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });

    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const id = `snap_${ts}`;
    const snapDir = path.join(this.backupsDir, id);
    fs.mkdirSync(snapDir, { recursive: true, mode: 0o700 });

    const entries = fs.readdirSync(this.dataDir, { withFileTypes: true });
    const files: string[] = [];
    let totalBytes = 0;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const src = path.join(this.dataDir, entry.name);
      const dest = path.join(snapDir, entry.name);
      fs.copyFileSync(src, dest);
      try {
        fs.chmodSync(dest, 0o600);
      } catch {
        // ignore chmod failures on filesystems that disallow it
      }
      files.push(entry.name);
      totalBytes += fs.statSync(dest).size;
    }

    const info: BackupSnapshotInfo = {
      id,
      createdAt: new Date().toISOString(),
      files,
      totalBytes,
    };

    fs.writeFileSync(
      path.join(snapDir, 'manifest.json'),
      JSON.stringify({ ...info, reason, version: process.env.npm_package_version || '0.1.0' }, null, 2),
      { encoding: 'utf8', mode: 0o600 }
    );

    this.lastBackup = info;
    this.pruneOldSnapshots();
    logger.info('backup_snapshot_created', { id, reason, fileCount: files.length, totalBytes });
    return info;
  }

  private pruneOldSnapshots() {
    const snapshots = this.listSnapshots();
    if (snapshots.length <= this.retentionCount) return;
    const toRemove = snapshots.slice(this.retentionCount);
    for (const snap of toRemove) {
      const target = path.join(this.backupsDir, snap.id);
      try {
        fs.rmSync(target, { recursive: true, force: true });
      } catch {
        // non-fatal cleanup error
      }
    }
  }

  listSnapshots(): BackupSnapshotInfo[] {
    if (!fs.existsSync(this.backupsDir)) return [];
    const dirs = fs.readdirSync(this.backupsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    const infos: BackupSnapshotInfo[] = [];
    for (const d of dirs) {
      const manifestPath = path.join(this.backupsDir, d.name, 'manifest.json');
      try {
        if (fs.existsSync(manifestPath)) {
          const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          infos.push({
            id: parsed.id || d.name,
            createdAt: parsed.createdAt || '',
            files: Array.isArray(parsed.files) ? parsed.files : [],
            totalBytes: Number(parsed.totalBytes || 0),
          });
        }
      } catch {
        // skip corrupt manifest
      }
    }
    return infos.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  restoreSnapshot(snapshotId: string): { restoredFiles: string[] } {
    if (!/^snap_[0-9A-Za-z\-]+$/.test(snapshotId)) {
      throw new Error('Invalid snapshot ID.');
    }
    const snapDir = path.resolve(this.backupsDir, snapshotId);
    const resolvedBackupsRoot = path.resolve(this.backupsDir);
    if (!snapDir.startsWith(resolvedBackupsRoot + path.sep) || !fs.existsSync(snapDir)) {
      throw new Error('Backup snapshot not found.');
    }
    // Create a safety backup before overwriting active data
    this.createSnapshot('pre_restore_safety');

    const restoredFiles: string[] = [];
    for (const entry of fs.readdirSync(snapDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name === 'manifest.json') continue;
      const src = path.resolve(snapDir, entry.name);
      const dest = path.resolve(this.dataDir, entry.name);
      if (!src.startsWith(snapDir + path.sep) || !dest.startsWith(path.resolve(this.dataDir) + path.sep)) continue;
      // Verify JSON integrity before restoring
      JSON.parse(fs.readFileSync(src, 'utf8'));
      fs.copyFileSync(src, dest);
      try {
        fs.chmodSync(dest, 0o600);
      } catch {
        // ignore chmod failures
      }
      restoredFiles.push(entry.name);
    }
    logger.info('backup_snapshot_restored', { snapshotId, restoredFiles });
    return { restoredFiles };
  }

  startScheduled(intervalMinutes?: number) {
    const mins = Math.max(5, Number(intervalMinutes || process.env.BACKUP_INTERVAL_MINUTES || 60));
    if (this.timer) clearInterval(this.timer);
    try {
      this.createSnapshot('startup');
    } catch (err) {
      logger.warn('startup_backup_failed', { error: String((err as Error)?.message || err) });
    }
    this.timer = setInterval(() => {
      try {
        this.createSnapshot('scheduled');
      } catch (err) {
        logger.warn('scheduled_backup_failed', { error: String((err as Error)?.message || err) });
      }
    }, mins * 60 * 1000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStatus() {
    return {
      lastBackupAt: this.lastBackup?.createdAt || null,
      lastBackupId: this.lastBackup?.id || null,
      snapshotCount: this.listSnapshots().length,
      retentionCount: this.retentionCount,
    };
  }
}
