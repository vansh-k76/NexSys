import { z } from 'zod';

const nonNegInt = z.number().int().min(0).max(10000);

function validateMatrixDimensions(
  matrix: number[][],
  rows: number,
  cols: number,
  label: string,
  ctx: z.RefinementCtx
) {
  if (matrix.length !== rows) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `${label} must have ${rows} rows`,
    });
    return;
  }
  for (let i = 0; i < rows; i++) {
    if (matrix[i].length !== cols) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${label} row ${i} must have ${cols} columns`,
      });
      return;
    }
  }
}

export const bankersSafetySchema = z
  .object({
    processNames: z.array(z.string().trim().min(1).max(16)).optional(),
    resourceNames: z.array(z.string().trim().min(1).max(16)).optional(),
    allocation: z.array(z.array(nonNegInt).min(1).max(8)).min(1).max(10),
    max: z.array(z.array(nonNegInt).min(1).max(8)).min(1).max(10),
    available: z.array(nonNegInt).min(1).max(8),
  })
  .superRefine((data, ctx) => {
    const rows = data.allocation.length;
    const cols = data.available.length;
    validateMatrixDimensions(data.allocation, rows, cols, 'allocation', ctx);
    validateMatrixDimensions(data.max, rows, cols, 'max', ctx);
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        if ((data.allocation[i]?.[j] ?? 0) > (data.max[i]?.[j] ?? 0)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Allocation[${i}][${j}] cannot exceed Max[${i}][${j}]`,
          });
          return;
        }
      }
    }
  });

export const bankersRequestSchema = z
  .object({
    processNames: z.array(z.string().trim().min(1).max(16)).optional(),
    resourceNames: z.array(z.string().trim().min(1).max(16)).optional(),
    allocation: z.array(z.array(nonNegInt).min(1).max(8)).min(1).max(10),
    max: z.array(z.array(nonNegInt).min(1).max(8)).min(1).max(10),
    available: z.array(nonNegInt).min(1).max(8),
    processIndex: z.number().int().min(0).max(9),
    request: z.array(nonNegInt).min(1).max(8),
  })
  .superRefine((data, ctx) => {
    const rows = data.allocation.length;
    const cols = data.available.length;
    validateMatrixDimensions(data.allocation, rows, cols, 'allocation', ctx);
    validateMatrixDimensions(data.max, rows, cols, 'max', ctx);
    if (data.processIndex >= rows) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `processIndex (${data.processIndex}) out of range [0..${rows - 1}]`,
      });
    }
    if (data.request.length !== cols) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `request vector length must equal available length (${cols})`,
      });
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        if ((data.allocation[i]?.[j] ?? 0) > (data.max[i]?.[j] ?? 0)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Allocation[${i}][${j}] cannot exceed Max[${i}][${j}]`,
          });
          return;
        }
      }
    }
  });

export const deadlockDetectSchema = z
  .object({
    processNames: z.array(z.string().trim().min(1).max(16)).optional(),
    resourceNames: z.array(z.string().trim().min(1).max(16)).optional(),
    allocation: z.array(z.array(nonNegInt).min(1).max(8)).min(1).max(10),
    request: z.array(z.array(nonNegInt).min(1).max(8)).min(1).max(10),
    available: z.array(nonNegInt).min(1).max(8),
  })
  .superRefine((data, ctx) => {
    const rows = data.allocation.length;
    const cols = data.available.length;
    validateMatrixDimensions(data.allocation, rows, cols, 'allocation', ctx);
    validateMatrixDimensions(data.request, rows, cols, 'request', ctx);
  });

export type BankersSafetyInput = z.infer<typeof bankersSafetySchema>;
export type BankersRequestInput = z.infer<typeof bankersRequestSchema>;
export type DeadlockDetectInput = z.infer<typeof deadlockDetectSchema>;

