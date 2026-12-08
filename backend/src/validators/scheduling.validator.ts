import { z } from 'zod';

export const SCHEDULING_ALGORITHMS = [
  'FCFS',
  'SJF',
  'SRTF',
  'RR',
  'PRIORITY_NP',
  'PRIORITY_P',
] as const;

export type SchedulingAlgorithm = (typeof SCHEDULING_ALGORITHMS)[number];

export const processSpecSchema = z.object({
  id: z.string().trim().min(1, 'Process ID is required').max(24),
  name: z.string().trim().min(1).max(32).optional(),
  arrivalTime: z.number().int().min(0, 'Arrival time must be >= 0').max(10000),
  burstTime: z.number().int().min(1, 'Burst time must be >= 1').max(10000),
  priority: z.number().int().min(0).max(100).default(1),
});

export const simulateScheduleSchema = z.object({
  algorithm: z.enum(SCHEDULING_ALGORITHMS),
  timeQuantum: z.number().int().min(1).max(1000).default(2),
  processes: z.array(processSpecSchema).min(1, 'At least one process is required').max(20),
});

export const compareScheduleSchema = z.object({
  timeQuantum: z.number().int().min(1).max(1000).default(2),
  processes: z.array(processSpecSchema).min(1, 'At least one process is required').max(20),
});

export const dispatchScheduleSchema = z
  .object({
    algorithm: z.enum(SCHEDULING_ALGORITHMS),
    timeQuantum: z.number().int().min(1).max(1000).default(2),
    burstScaleMs: z.number().int().min(10).max(500).default(60),
    processes: z.array(processSpecSchema).min(1, 'At least one process is required').max(10),
  })
  .superRefine((data, ctx) => {
    const totalBurst = data.processes.reduce((sum, p) => sum + p.burstTime, 0);
    if (totalBurst > 250) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['processes'],
        message: 'Total burst time across dispatched processes cannot exceed 250 units.',
      });
    }
    if (totalBurst * data.burstScaleMs > 15_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['burstScaleMs'],
        message: 'Total scheduled dispatch duration (totalBurst * burstScaleMs) cannot exceed 15000ms.',
      });
    }
  });

export type ProcessSpecInput = z.infer<typeof processSpecSchema>;
export type SimulateScheduleInput = z.infer<typeof simulateScheduleSchema>;
export type CompareScheduleInput = z.infer<typeof compareScheduleSchema>;
export type DispatchScheduleInput = z.infer<typeof dispatchScheduleSchema>;

