import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CONFIG } from '../config/index.js';
import { getDatabase } from '../repositories/db.js';

export class SandboxSecurityError extends Error {
  public readonly statusCode = 403;
  public readonly code = 'PATH_TRAVERSAL_BLOCKED';
  constructor(message: string) {
    super(message);
    this.name = 'SandboxSecurityError';
  }
}

export class SandboxNotFoundError extends Error {
  public readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'SandboxNotFoundError';
  }
}

export class SandboxConflictError extends Error {
  public readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'SandboxConflictError';
  }
}

export class SandboxPermissionError extends Error {
  public readonly statusCode = 403;
  public readonly code = 'PERMISSION_DENIED';
  constructor(message: string) {
    super(message);
    this.name = 'SandboxPermissionError';
  }
}

export interface FileMetadata {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  size: number;
  inode: number;
  modeOctal: string;
  modeSymbolic: string;
  uid: number;
  gid: number;
  links: number;
  modifiedAt: string;
  createdAt: string;
}

function getSandboxRoot(): string {
  const configured = process.env.SANDBOX_DIR || CONFIG.SANDBOX_DIR;
  if (!fs.existsSync(configured)) {
    fs.mkdirSync(configured, { recursive: true });
  }
  return fs.realpathSync(configured);
}

function formatSymbolicMode(mode: number, isDir: boolean): string {
  const typeChar = isDir ? 'd' : '-';
  const bits = [0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001];
  const chars = ['r', 'w', 'x', 'r', 'w', 'x', 'r', 'w', 'x'];
  let out = typeChar;
  for (let i = 0; i < bits.length; i++) {
    out += (mode & bits[i]) !== 0 ? chars[i] : '-';
  }
  return out;
}

function buildMetadata(absPath: string, rootDir: string): FileMetadata {
  const st = fs.statSync(absPath);
  const rel = path.relative(rootDir, absPath).split(path.sep).join('/');
  const modeBits = st.mode & 0o777;
  return {
    name: rel === '' ? 'sandbox' : path.basename(absPath),
    relativePath: rel === '' ? '.' : rel,
    type: st.isDirectory() ? 'directory' : 'file',
    size: st.size,
    inode: st.ino,
    modeOctal: modeBits.toString(8).padStart(3, '0'),
    modeSymbolic: formatSymbolicMode(modeBits, st.isDirectory()),
    uid: st.uid,
    gid: st.gid,
    links: st.nlink,
    modifiedAt: st.mtime.toISOString(),
    createdAt: st.birthtime.toISOString(),
  };
}

function logFileAudit(params: {
  opType: string;
  filePath: string;
  fileSize?: number;
  permissions?: string;
  status: 'SUCCESS' | 'BLOCKED' | 'ERROR';
  errorMessage?: string;
}): void {
  try {
    const db = getDatabase();
    db.prepare(
      `INSERT INTO file_operations (id, op_type, file_path, file_size, permissions, status, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `fop-${crypto.randomUUID().slice(0, 8)}`,
      params.opType,
      params.filePath,
      params.fileSize ?? 0,
      params.permissions ?? null,
      params.status,
      params.errorMessage ?? null
    );
  } catch {
    // non-fatal audit logging failure
  }
}

export function resolveSafeSandboxPath(rawInputPath: string, opTypeForAudit: string): {
  rootDir: string;
  targetPath: string;
  relativePath: string;
} {
  const rootDir = getSandboxRoot();
  const normalizedInput = (rawInputPath || '.').trim();

  if (
    normalizedInput.includes('\0') ||
    normalizedInput.startsWith('/') ||
    normalizedInput.startsWith('\\') ||
    /^[a-zA-Z]:/.test(normalizedInput)
  ) {
    const msg = `Blocked absolute or null-byte path access outside sandbox/: "${normalizedInput}"`;
    logFileAudit({ opType: opTypeForAudit, filePath: normalizedInput, status: 'BLOCKED', errorMessage: msg });
    throw new SandboxSecurityError(msg);
  }

  const segments = normalizedInput.split(/[\\/]+/).filter(Boolean);
  if (segments.some((seg) => seg === '..')) {
    const msg = `Blocked path traversal sequence ("..") targeting "${normalizedInput}"`;
    logFileAudit({ opType: opTypeForAudit, filePath: normalizedInput, status: 'BLOCKED', errorMessage: msg });
    throw new SandboxSecurityError(msg);
  }

  const candidate = path.resolve(rootDir, normalizedInput);
  const rel = path.relative(rootDir, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    const msg = `Canonical path resolved outside sandbox/ jail: "${normalizedInput}"`;
    logFileAudit({ opType: opTypeForAudit, filePath: normalizedInput, status: 'BLOCKED', errorMessage: msg });
    throw new SandboxSecurityError(msg);
  }

  // Symlink escape defense: verify nearest existing ancestor's realpath stays inside rootDir
  let checkPath = candidate;
  while (!fs.existsSync(checkPath)) {
    const parent = path.dirname(checkPath);
    if (parent === checkPath) break;
    checkPath = parent;
  }
  if (fs.existsSync(checkPath)) {
    const realCheck = fs.realpathSync(checkPath);
    const relReal = path.relative(rootDir, realCheck);
    if (relReal.startsWith('..') || path.isAbsolute(relReal)) {
      const msg = `Symlink escape blocked outside sandbox/: "${normalizedInput}"`;
      logFileAudit({ opType: opTypeForAudit, filePath: normalizedInput, status: 'BLOCKED', errorMessage: msg });
      throw new SandboxSecurityError(msg);
    }
  }

  return {
    rootDir,
    targetPath: candidate,
    relativePath: rel === '' ? '.' : rel.split(path.sep).join('/'),
  };
}

function seedStarterFilesIfEmpty(rootDir: string): void {
  const entries = fs.readdirSync(rootDir);
  if (entries.length === 0) {
    const readmePath = path.join(rootDir, 'welcome.txt');
    fs.writeFileSync(
      readmePath,
      'NexSys Sandboxed Workspace\nAll file operations are strictly jailed inside sandbox/.\n',
      'utf8'
    );
  }
}

export class SandboxFsService {
  public static listTree(rawPath = '.'): { rootPath: string; currentDir: string; entries: FileMetadata[] } {
    const root = getSandboxRoot();
    seedStarterFilesIfEmpty(root);

    const { rootDir, targetPath, relativePath } = resolveSafeSandboxPath(rawPath, 'LIST');
    if (!fs.existsSync(targetPath)) {
      throw new SandboxNotFoundError(`Directory not found: ${relativePath}`);
    }
    const stat = fs.statSync(targetPath);
    if (!stat.isDirectory()) {
      throw new SandboxNotFoundError(`Path is not a directory: ${relativePath}`);
    }

    const items = fs.readdirSync(targetPath).sort();
    const entries: FileMetadata[] = items.map((name) => buildMetadata(path.join(targetPath, name), rootDir));

    return {
      rootPath: 'sandbox/',
      currentDir: relativePath,
      entries,
    };
  }

  public static readFile(rawPath: string): { metadata: FileMetadata; content: string } {
    const { rootDir, targetPath, relativePath } = resolveSafeSandboxPath(rawPath, 'READ');
    if (!fs.existsSync(targetPath)) {
      throw new SandboxNotFoundError(`File not found: ${relativePath}`);
    }
    const st = fs.statSync(targetPath);
    if (st.isDirectory()) {
      throw new SandboxConflictError(`Cannot read directory as file: ${relativePath}`);
    }
    const content = fs.readFileSync(targetPath, 'utf8');
    const metadata = buildMetadata(targetPath, rootDir);
    logFileAudit({
      opType: 'READ',
      filePath: relativePath,
      fileSize: metadata.size,
      permissions: metadata.modeOctal,
      status: 'SUCCESS',
    });
    return { metadata, content };
  }

  public static createFile(rawPath: string, content: string): { metadata: FileMetadata } {
    const { rootDir, targetPath, relativePath } = resolveSafeSandboxPath(rawPath, 'CREATE');
    if (relativePath === '.') {
      throw new SandboxSecurityError('Cannot create file overwriting sandbox root');
    }
    if (fs.existsSync(targetPath)) {
      throw new SandboxConflictError(`File or directory already exists: ${relativePath}`);
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, content, 'utf8');
    const metadata = buildMetadata(targetPath, rootDir);
    logFileAudit({
      opType: 'CREATE',
      filePath: relativePath,
      fileSize: metadata.size,
      permissions: metadata.modeOctal,
      status: 'SUCCESS',
    });
    return { metadata };
  }

  public static writeFile(rawPath: string, content: string, append: boolean): { metadata: FileMetadata } {
    const opType = append ? 'APPEND' : 'WRITE';
    const { rootDir, targetPath, relativePath } = resolveSafeSandboxPath(rawPath, opType);
    if (relativePath === '.') {
      throw new SandboxSecurityError('Cannot write to sandbox root directory');
    }
    if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
      throw new SandboxConflictError(`Target is a directory: ${relativePath}`);
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    try {
      if (append) {
        fs.appendFileSync(targetPath, content, 'utf8');
      } else {
        fs.writeFileSync(targetPath, content, 'utf8');
      }
    } catch (err: any) {
      if (err.code === 'EACCES' || err.code === 'EPERM') {
        const msg = `Permission denied writing to ${relativePath} (file may be read-only via chmod)`;
        logFileAudit({ opType, filePath: relativePath, status: 'ERROR', errorMessage: msg });
        throw new SandboxPermissionError(msg);
      }
      throw err;
    }

    const metadata = buildMetadata(targetPath, rootDir);
    logFileAudit({
      opType,
      filePath: relativePath,
      fileSize: metadata.size,
      permissions: metadata.modeOctal,
      status: 'SUCCESS',
    });
    return { metadata };
  }

  public static mkdir(rawPath: string): { metadata: FileMetadata } {
    const { rootDir, targetPath, relativePath } = resolveSafeSandboxPath(rawPath, 'MKDIR');
    if (relativePath === '.') {
      throw new SandboxConflictError('Sandbox root already exists');
    }
    if (fs.existsSync(targetPath)) {
      throw new SandboxConflictError(`Path already exists: ${relativePath}`);
    }
    fs.mkdirSync(targetPath, { recursive: true });
    const metadata = buildMetadata(targetPath, rootDir);
    logFileAudit({
      opType: 'MKDIR',
      filePath: relativePath,
      fileSize: 0,
      permissions: metadata.modeOctal,
      status: 'SUCCESS',
    });
    return { metadata };
  }

  public static chmod(rawPath: string, modeStr: string): { metadata: FileMetadata; appliedOctal: string } {
    const { rootDir, targetPath, relativePath } = resolveSafeSandboxPath(rawPath, 'CHMOD');
    if (!fs.existsSync(targetPath)) {
      throw new SandboxNotFoundError(`Target path not found: ${relativePath}`);
    }
    const modeNum = parseInt(modeStr, 8);
    fs.chmodSync(targetPath, modeNum);
    const metadata = buildMetadata(targetPath, rootDir);
    const appliedOctal = modeNum.toString(8).padStart(3, '0');
    logFileAudit({
      opType: 'CHMOD',
      filePath: relativePath,
      fileSize: metadata.size,
      permissions: appliedOctal,
      status: 'SUCCESS',
    });
    return { metadata, appliedOctal };
  }

  public static deletePath(rawPath: string): { deletedPath: string } {
    const { targetPath, relativePath } = resolveSafeSandboxPath(rawPath, 'DELETE');
    if (relativePath === '.') {
      const msg = 'Blocked deletion of sandbox/ root directory';
      logFileAudit({ opType: 'DELETE', filePath: relativePath, status: 'BLOCKED', errorMessage: msg });
      throw new SandboxSecurityError(msg);
    }
    if (!fs.existsSync(targetPath)) {
      throw new SandboxNotFoundError(`Target not found: ${relativePath}`);
    }
    const st = fs.statSync(targetPath);
    if (st.isDirectory()) {
      fs.rmSync(targetPath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(targetPath);
    }
    logFileAudit({
      opType: 'DELETE',
      filePath: relativePath,
      fileSize: st.size,
      status: 'SUCCESS',
    });
    return { deletedPath: relativePath };
  }

  public static getAuditLog(limit = 25) {
    const db = getDatabase();
    return db
      .prepare(
        `SELECT id, op_type as opType, file_path as filePath, file_size as fileSize,
                permissions, status, error_message as errorMessage, executed_at as executedAt
         FROM file_operations
         ORDER BY executed_at DESC, rowid DESC
         LIMIT ?`
      )
      .all(limit);
  }
}

