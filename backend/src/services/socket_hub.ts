import crypto from 'crypto';
import { Server as SocketIOServer } from 'socket.io';

export type NotificationCategory =
  | 'WORKLOAD_COMPLETED'
  | 'WORKLOAD_FAILED'
  | 'WORKLOAD_STARTED'
  | 'LOCK_TIMEOUT'
  | 'DEADLOCK_DETECTED'
  | 'SYSTEM_INFO';

export interface SystemNotification {
  id: string;
  category: NotificationCategory;
  severity: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  workloadId?: string;
  timestamp: string;
}

let ioInstance: SocketIOServer | null = null;
const recentNotifications: SystemNotification[] = [];

export function setSocketServer(io: SocketIOServer): void {
  ioInstance = io;
}

export function getConnectedSocketCount(): number {
  return ioInstance ? ioInstance.engine.clientsCount : 0;
}

export function emitSocketEvent(event: string, payload: unknown): void {
  if (ioInstance) {
    ioInstance.emit(event, payload);
  }
}

export function emitSystemNotification(params: {
  category: NotificationCategory;
  severity: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  workloadId?: string;
}): SystemNotification {
  const note: SystemNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 10)}`,
    category: params.category,
    severity: params.severity,
    title: params.title,
    message: params.message,
    workloadId: params.workloadId,
    timestamp: new Date().toISOString(),
  };

  recentNotifications.unshift(note);
  if (recentNotifications.length > 40) {
    recentNotifications.length = 40;
  }

  emitSocketEvent('notification:event', note);
  return note;
}

export function getRecentNotifications(limit = 20): SystemNotification[] {
  return recentNotifications.slice(0, Math.min(Math.max(limit, 1), 40));
}
