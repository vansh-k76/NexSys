import { Request, Response } from 'express';
import { ZodTypeAny } from 'zod';
import {
  contiguousAllocateSchema,
  contiguousCompactSchema,
  contiguousCompareSchema,
  pageReplacementCompareSchema,
  pageReplacementSchema,
  pagingTranslateSchema,
} from '../validators/memory.validator.js';
import { MemoryService } from '../services/memory.service.js';

function handleValidated<T>(
  req: Request,
  res: Response,
  schema: ZodTypeAny,
  errorMessage: string,
  executor: (data: T) => unknown
): void {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      status: 'error',
      message: errorMessage,
      issues: parsed.error.flatten().fieldErrors,
      formErrors: parsed.error.flatten().formErrors,
    });
    return;
  }

  const data = executor(parsed.data as T);
  res.json({ status: 'ok', data });
}

export class MemoryController {
  static simulateContiguous(req: Request, res: Response): void {
    handleValidated(
      req,
      res,
      contiguousAllocateSchema,
      'Invalid contiguous allocation parameters',
      MemoryService.runContiguousSimulation
    );
  }

  static compareContiguous(req: Request, res: Response): void {
    handleValidated(
      req,
      res,
      contiguousCompareSchema,
      'Invalid contiguous comparison parameters',
      MemoryService.runContiguousComparison
    );
  }

  static compactContiguous(req: Request, res: Response): void {
    handleValidated(
      req,
      res,
      contiguousCompactSchema,
      'Invalid memory block compaction parameters',
      MemoryService.runContiguousCompaction
    );
  }

  static translatePaging(req: Request, res: Response): void {
    handleValidated(
      req,
      res,
      pagingTranslateSchema,
      'Invalid paging address translation parameters',
      MemoryService.runPagingTranslation
    );
  }

  static simulatePageReplacement(req: Request, res: Response): void {
    handleValidated(
      req,
      res,
      pageReplacementSchema,
      'Invalid page replacement parameters',
      MemoryService.runPageReplacement
    );
  }

  static comparePageReplacement(req: Request, res: Response): void {
    handleValidated(
      req,
      res,
      pageReplacementCompareSchema,
      'Invalid page replacement comparison parameters',
      MemoryService.runPageReplacementCompare
    );
  }
}

