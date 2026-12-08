import { z } from 'zod';

export const benchmarkRunSchema = z
  .object({
    workloadType: z.enum(['PRIME_SIEVE', 'MATRIX_MULTIPLY']).default('PRIME_SIEVE'),
    problemSize: z.number().int().min(10).max(2_000_000).optional(),
    threadCounts: z.array(z.number().int().min(1).max(16)).min(1).max(8).default([1, 2, 4, 8]),
    parallelFraction: z.number().min(0.1).max(1).default(0.95),
  })
  .superRefine((val, ctx) => {
    if (val.workloadType === 'MATRIX_MULTIPLY' && val.problemSize !== undefined && val.problemSize > 320) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['problemSize'],
        message: 'Matrix dimension must be <= 320 to prevent CPU starvation.',
      });
    }
    if (val.workloadType === 'PRIME_SIEVE' && val.problemSize !== undefined && val.problemSize < 1000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['problemSize'],
        message: 'Prime limit must be >= 1000.',
      });
    }
  });

export const historyQuerySchema = z.object({
  workloadType: z.string().trim().max(64).optional(),
  status: z.enum(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', '']).optional(),
  fromDate: z.string().trim().max(32).optional(),
  toDate: z.string().trim().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export type BenchmarkRunInput = z.infer<typeof benchmarkRunSchema>;
export type HistoryQueryInput = z.infer<typeof historyQuerySchema>;

