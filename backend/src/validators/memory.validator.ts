import { z } from 'zod';

const processRequestSchema = z.object({
  processName: z.string().trim().min(1).max(32).optional(),
  size: z.number().int().min(1).max(1_048_576),
});

export const contiguousAllocateSchema = z.object({
  partitions: z.array(z.number().int().min(1).max(1_048_576)).min(1).max(32),
  requests: z.array(processRequestSchema).min(1).max(32),
  algorithm: z.enum(['FIRST_FIT', 'BEST_FIT', 'WORST_FIT']).default('FIRST_FIT'),
  partitionMode: z.enum(['DYNAMIC', 'FIXED']).default('DYNAMIC'),
});

export const contiguousCompareSchema = z.object({
  partitions: z.array(z.number().int().min(1).max(1_048_576)).min(1).max(32),
  requests: z.array(processRequestSchema).min(1).max(32),
  partitionMode: z.enum(['DYNAMIC', 'FIXED']).default('DYNAMIC'),
});

const memoryBlockSchema = z.object({
  id: z.string().min(1),
  start: z.number().int().min(0),
  size: z.number().int().min(1),
  status: z.enum(['FREE', 'ALLOCATED']),
  processName: z.string().optional(),
  requestedSize: z.number().int().min(0).optional(),
  internalFragmentation: z.number().int().min(0).optional(),
});

export const contiguousCompactSchema = z.object({
  blocks: z.array(memoryBlockSchema).min(1).max(64),
});

export const pagingTranslateSchema = z
  .object({
    pageSize: z
      .number()
      .int()
      .min(64)
      .max(65536)
      .refine((v) => (v & (v - 1)) === 0, {
        message: 'pageSize must be a power of 2 (64 to 65536)',
      }),
    logicalAddress: z.number().int().min(0).max(16_777_216),
    innerTableSize: z.number().int().min(2).max(64).default(4),
    tlbAccessNs: z.number().min(1).max(1000).default(20),
    memAccessNs: z.number().min(1).max(10000).default(100),
    tlb: z
      .array(
        z.object({
          pageNumber: z.number().int().min(0),
          frameNumber: z.number().int().min(0),
        })
      )
      .max(64)
      .default([]),
    pageTable: z
      .array(
        z.object({
          pageNumber: z.number().int().min(0),
          frameNumber: z.number().int().min(0),
          valid: z.boolean().default(true),
        })
      )
      .max(256)
      .default([]),
  });

export const pageReplacementSchema = z.object({
  referenceString: z.array(z.number().int().min(0).max(99)).min(1).max(100),
  frameCount: z.number().int().min(1).max(16),
  algorithm: z.enum(['FIFO', 'LRU', 'OPTIMAL']).default('LRU'),
  checkBelady: z.boolean().default(false),
});

export const pageReplacementCompareSchema = z.object({
  referenceString: z.array(z.number().int().min(0).max(99)).min(1).max(100),
  frameCount: z.number().int().min(1).max(16),
});

export type ContiguousAllocateInput = z.infer<typeof contiguousAllocateSchema>;
export type ContiguousCompareInput = z.infer<typeof contiguousCompareSchema>;
export type ContiguousCompactInput = z.infer<typeof contiguousCompactSchema>;
export type PagingTranslateInput = z.infer<typeof pagingTranslateSchema>;
export type PageReplacementInput = z.infer<typeof pageReplacementSchema>;
export type PageReplacementCompareInput = z.infer<typeof pageReplacementCompareSchema>;

