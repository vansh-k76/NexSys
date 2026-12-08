import { z } from 'zod';

export const QUEUE_ALGORITHMS = ['RR', 'FCFS', 'SJF', 'PRIORITY'] as const;
export type QueueAlgorithm = (typeof QUEUE_ALGORITHMS)[number];

export const mlfqProcessSpecSchema = z.object({
  id: z.string().trim().min(1, 'Process ID is required').max(24),
  name: z.string().trim().min(1).max(32).optional(),
  arrivalTime: z.number().int().min(0, 'Arrival time must be >= 0').max(10000),
  burstTime: z.number().int().min(1, 'Burst time must be >= 1').max(10000),
  priority: z.number().int().min(0).max(100).default(1),
  isIoBound: z.boolean().default(false),
});

export const simulateMlfqSchema = z.object({
  processes: z.array(mlfqProcessSpecSchema).min(1, 'At least one process is required').max(20),
  // Algorithm for each priority queue (2 to 6 queues supported)
  queueAlgorithms: z
    .array(z.enum(QUEUE_ALGORITHMS))
    .min(2)
    .max(6)
    .default(['RR', 'RR', 'RR', 'FCFS']),
  // Priority Queues time quanta (used for RR or quantum-capped queues)
  queueQuanta: z
    .array(z.number().int().min(1).max(100))
    .min(2)
    .max(6)
    .default([2, 4, 8, 16]),
  // Starvation prevention aging threshold: waiting time after which a thread is promoted
  agingThreshold: z.number().int().min(5).max(1000).default(20),
});

export const dispatchMlfqSchema = simulateMlfqSchema.extend({
  burstScaleMs: z.number().int().min(10).max(500).default(50),
});

export const pipSimulationSchema = z.object({
  enablePriorityInheritance: z.boolean().default(true),
  lowPriorityArrivalTime: z.number().int().min(0).max(100).default(0),
  lowPriorityBurstTime: z.number().int().min(1).max(100).default(8),
  lowPriorityCriticalStart: z.number().int().min(0).max(100).default(2),
  lowPriorityCriticalDuration: z.number().int().min(1).max(100).default(4),

  medPriorityArrivalTime: z.number().int().min(0).max(100).default(3),
  medPriorityBurstTime: z.number().int().min(1).max(100).default(6),

  highPriorityArrivalTime: z.number().int().min(0).max(100).default(4),
  highPriorityBurstTime: z.number().int().min(1).max(100).default(4),
  highPriorityCriticalDuration: z.number().int().min(1).max(100).default(2),
});

export type MlfqProcessInput = z.infer<typeof mlfqProcessSpecSchema>;
export type SimulateMlfqInput = z.infer<typeof simulateMlfqSchema>;
export type DispatchMlfqInput = z.infer<typeof dispatchMlfqSchema>;
export type PipSimulationInput = z.infer<typeof pipSimulationSchema>;
