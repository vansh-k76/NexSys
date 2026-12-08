import { z } from 'zod';

export const diskSimulateSchema = z
  .object({
    requests: z.array(z.number().int().min(0).max(10_000)).min(1).max(100),
    headStart: z.number().int().min(0).max(10_000),
    diskSize: z.number().int().min(10).max(10_001).default(200),
    direction: z.enum(['UP', 'DOWN']).default('UP'),
    algorithm: z.enum(['FCFS', 'SSTF', 'SCAN', 'C_SCAN', 'LOOK', 'C_LOOK']).default('SCAN'),
  })
  .superRefine((val, ctx) => {
    if (val.headStart >= val.diskSize) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['headStart'],
        message: `headStart (${val.headStart}) must be less than diskSize (${val.diskSize})`,
      });
    }
    const invalidReq = val.requests.find((r) => r >= val.diskSize);
    if (invalidReq !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requests'],
        message: `Cylinder request ${invalidReq} exceeds disk boundary (${val.diskSize - 1})`,
      });
    }
  });

export const diskCompareSchema = z
  .object({
    requests: z.array(z.number().int().min(0).max(10_000)).min(1).max(100),
    headStart: z.number().int().min(0).max(10_000),
    diskSize: z.number().int().min(10).max(10_001).default(200),
    direction: z.enum(['UP', 'DOWN']).default('UP'),
  })
  .superRefine((val, ctx) => {
    if (val.headStart >= val.diskSize) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['headStart'],
        message: `headStart (${val.headStart}) must be less than diskSize (${val.diskSize})`,
      });
    }
    const invalidReq = val.requests.find((r) => r >= val.diskSize);
    if (invalidReq !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requests'],
        message: `Cylinder request ${invalidReq} exceeds disk boundary (${val.diskSize - 1})`,
      });
    }
  });

export const filePathOnlySchema = z.object({
  path: z.string().min(1).max(512),
});

export const fileWriteSchema = z.object({
  path: z.string().min(1).max(512),
  content: z.string().max(1_000_000).default(''),
  append: z.boolean().default(false),
});

export const fileChmodSchema = z.object({
  path: z.string().min(1).max(512),
  mode: z.string().regex(/^0?[0-7]{3}$/, 'Mode must be a 3-digit or 4-digit octal permission string like 0644'),
});

export type DiskSimulateInput = z.infer<typeof diskSimulateSchema>;
export type DiskCompareInput = z.infer<typeof diskCompareSchema>;

