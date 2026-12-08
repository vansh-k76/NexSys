import { z } from 'zod';

export const threadPoolSchema = z.object({
  numThreads: z.number().int().min(1).max(16).default(4),
  workUnits: z.number().int().min(10000).max(500000).default(120000),
});

export const raceConditionSchema = z.object({
  numThreads: z.number().int().min(2).max(16).default(4),
  iterationsPerThread: z.number().int().min(100).max(50000).default(5000),
  synchronized: z.boolean().default(false),
});

export const producerConsumerSchema = z.object({
  bufferSize: z.number().int().min(2).max(12).default(5),
  producers: z.number().int().min(1).max(4).default(2),
  consumers: z.number().int().min(1).max(4).default(2),
  itemsPerProducer: z.number().int().min(1).max(12).default(4),
  delayMs: z.number().int().min(5).max(200).default(35),
});

export const readersWritersSchema = z.object({
  readers: z.number().int().min(1).max(8).default(4),
  writers: z.number().int().min(1).max(4).default(2),
  iterations: z.number().int().min(1).max(8).default(3),
  delayMs: z.number().int().min(5).max(200).default(35),
});

export const diningPhilosophersSchema = z.object({
  philosophers: z.number().int().min(3).max(7).default(5),
  rounds: z.number().int().min(1).max(6).default(3),
  strategy: z.enum(['RESOURCE_HIERARCHY', 'ASYMMETRIC']).default('RESOURCE_HIERARCHY'),
  delayMs: z.number().int().min(5).max(200).default(40),
});

export type ThreadPoolInput = z.infer<typeof threadPoolSchema>;
export type RaceConditionInput = z.infer<typeof raceConditionSchema>;
export type ProducerConsumerInput = z.infer<typeof producerConsumerSchema>;
export type ReadersWritersInput = z.infer<typeof readersWritersSchema>;
export type DiningPhilosophersInput = z.infer<typeof diningPhilosophersSchema>;

