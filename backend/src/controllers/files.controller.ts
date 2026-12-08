import { Request, Response } from 'express';
import { fileChmodSchema, filePathOnlySchema, fileWriteSchema } from '../validators/storage.validator.js';
import {
  SandboxConflictError,
  SandboxFsService,
  SandboxNotFoundError,
  SandboxPermissionError,
  SandboxSecurityError,
} from '../services/sandbox_fs.service.js';

function handleFsOp(res: Response, fn: () => unknown): void {
  try {
    const data = fn();
    res.json({ status: 'ok', data });
  } catch (err: any) {
    if (err instanceof SandboxSecurityError || err instanceof SandboxPermissionError) {
      res.status(403).json({ status: 'error', code: err.code, message: err.message });
      return;
    }
    if (err instanceof SandboxNotFoundError) {
      res.status(404).json({ status: 'error', message: err.message });
      return;
    }
    if (err instanceof SandboxConflictError) {
      res.status(409).json({ status: 'error', message: err.message });
      return;
    }
    res.status(500).json({ status: 'error', message: err?.message || 'File operation failed' });
  }
}

export class FilesController {
  static listTree(req: Request, res: Response): void {
    const rawPath = typeof req.query.path === 'string' && req.query.path.length > 0 ? req.query.path : '.';
    const parsed = filePathOnlySchema.safeParse({ path: rawPath });
    if (!parsed.success || parsed.data.path.includes('\0')) {
      res.status(400).json({ status: 'error', message: 'Invalid directory path parameter' });
      return;
    }
    handleFsOp(res, () => SandboxFsService.listTree(parsed.data.path));
  }

  static readFile(req: Request, res: Response): void {
    const parsed = filePathOnlySchema.safeParse({ path: req.query.path });
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Missing or invalid file path parameter' });
      return;
    }
    handleFsOp(res, () => SandboxFsService.readFile(parsed.data.path));
  }

  static createFile(req: Request, res: Response): void {
    const parsed = fileWriteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid file create payload',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    handleFsOp(res, () => SandboxFsService.createFile(parsed.data.path, parsed.data.content));
  }

  static writeFile(req: Request, res: Response): void {
    const parsed = fileWriteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid file write payload',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    handleFsOp(res, () =>
      SandboxFsService.writeFile(parsed.data.path, parsed.data.content, parsed.data.append)
    );
  }

  static mkdir(req: Request, res: Response): void {
    const parsed = filePathOnlySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid directory path parameter' });
      return;
    }
    handleFsOp(res, () => SandboxFsService.mkdir(parsed.data.path));
  }

  static chmod(req: Request, res: Response): void {
    const parsed = fileChmodSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid chmod parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    handleFsOp(res, () => SandboxFsService.chmod(parsed.data.path, parsed.data.mode));
  }

  static deletePath(req: Request, res: Response): void {
    const raw = typeof req.query.path === 'string' ? req.query.path : req.body?.path;
    const parsed = filePathOnlySchema.safeParse({ path: raw });
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Missing or invalid target path parameter' });
      return;
    }
    handleFsOp(res, () => SandboxFsService.deletePath(parsed.data.path));
  }

  static auditLog(req: Request, res: Response): void {
    const limit = typeof req.query.limit === 'string' ? Math.min(100, Math.max(1, Number(req.query.limit) || 25)) : 25;
    res.json({ status: 'ok', data: SandboxFsService.getAuditLog(limit) });
  }
}

