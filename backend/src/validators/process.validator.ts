import { z } from 'zod';

export const ALLOWED_PROGRAMS = [
  'COMPUTE_PRIME',
  'SLEEP_WORKER',
  'ECHO_ENV',
  'UNAME_INFO',
  'DATE_STAMP',
] as const;

export const ALLOWED_IPC_TRANSFORMS = [
  'UPPERCASE_CHECKSUM',
  'REVERSE_HASH',
  'SUM_SQUARES',
] as const;

export const ALLOWED_LIFECYCLE_MODES = ['ZOMBIE', 'ORPHAN', 'BOTH'] as const;

export const forkExecSchema = z.object({
  program: z.enum(ALLOWED_PROGRAMS).default('SLEEP_WORKER'),
  count: z.number().int().min(1).max(8).default(1),
  durationMs: z.number().int().min(100).max(10000).default(1000),
  label: z.string().trim().max(64).optional(),
});

export const ipcPipeSchema = z.object({
  payload: z.string().min(1, 'Payload cannot be empty').max(1024, 'Payload max length is 1024 characters'),
  transform: z.enum(ALLOWED_IPC_TRANSFORMS).default('UPPERCASE_CHECKSUM'),
});

export const zombieOrphanSchema = z.object({
  mode: z.enum(ALLOWED_LIFECYCLE_MODES).default('BOTH'),
  holdMs: z.number().int().min(300).max(5000).default(1200),
});

export type ForkExecInput = z.infer<typeof forkExecSchema>;
export type IpcPipeInput = z.infer<typeof ipcPipeSchema>;
export type ZombieOrphanInput = z.infer<typeof zombieOrphanSchema>;

