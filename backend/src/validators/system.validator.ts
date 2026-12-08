import { z } from 'zod';

export const systemSettingsPatchSchema = z.object({
  telemetryEnabled: z.boolean().optional(),
  telemetryIntervalMs: z.number().int().min(500).max(10000).optional(),
  restFallbackIntervalMs: z.number().int().min(1000).max(15000).optional(),
  theme: z.enum(['dark-cyan', 'high-contrast', 'emerald-terminal']).optional(),
  toastNotifications: z.boolean().optional(),
  maxHistoryLimit: z.number().int().min(10).max(500).optional(),
});

export const testNotificationSchema = z.object({
  category: z.enum([
    'WORKLOAD_COMPLETED',
    'WORKLOAD_FAILED',
    'WORKLOAD_STARTED',
    'LOCK_TIMEOUT',
    'DEADLOCK_DETECTED',
    'SYSTEM_INFO',
  ]),
  title: z.string().min(1).max(120).optional(),
  message: z.string().min(1).max(300).optional(),
});

