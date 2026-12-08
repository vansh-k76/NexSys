import { Router, Request, Response } from 'express';
import { getDatabase } from '../repositories/db.js';
import { EngineBridge } from '../services/engine_bridge.js';

export const healthRouter = Router();

healthRouter.get('/health', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const dbCheck = db.prepare('SELECT 1 as alive').get() as { alive: number };
    const engineBridge = EngineBridge.getInstance();

    res.json({
      status: 'ok',
      platform: 'NexSys Unified Control Plane',
      hostOs: process.platform,
      version: '2.0.0',
      phase: 11,
      timestamp: new Date().toISOString(),
      services: {
        database: dbCheck.alive === 1 ? 'connected' : 'error',
        engineBridge: engineBridge.isEngineBinaryAvailable() ? 'ready' : 'supervisor_mode',
        executionMode: engineBridge.getExecutionMode(),
      },
    });
  } catch (error: any) {
    res.status(500).json({
      status: 'error',
      message: error.message,
    });
  }
});

healthRouter.post('/ping-pong', (req: Request, res: Response) => {
  const { clientTime, payload } = req.body;
  res.json({
    reply: 'pong',
    serverTime: new Date().toISOString(),
    clientTime,
    echo: payload || 'NexSys System Operational',
  });
});

