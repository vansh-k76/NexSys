import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import { CONFIG } from './config/index.js';
import { getDatabase } from './repositories/db.js';
import { healthRouter } from './routes/health.js';
import { processRouter } from './routes/process.routes.js';
import { schedulingRouter } from './routes/scheduling.routes.js';
import { syncRouter } from './routes/sync.routes.js';
import { deadlockRouter } from './routes/deadlock.routes.js';
import { memoryRouter } from './routes/memory.routes.js';
import { diskRouter } from './routes/disk.routes.js';
import { filesRouter } from './routes/files.routes.js';
import { telemetryRouter } from './routes/telemetry.routes.js';
import { analyticsRouter } from './routes/analytics.routes.js';
import { workloadsRouter } from './routes/workloads.routes.js';
import { systemRouter } from './routes/system.routes.js';
import { mlfqRouter } from './routes/mlfq.routes.js';
import { setSocketServer } from './services/socket_hub.js';
import { TelemetryService } from './services/telemetry.service.js';

const app = express();
const server = http.createServer(app);

// Configure Socket.io
export const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});
setSocketServer(io);

app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
});

const computeRateBucket = new Map<string, { count: number; windowStart: number }>();
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_REQUESTS = 120;

export function computeRateLimitMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const key = req.ip || 'local';
  const now = Date.now();
  const entry = computeRateBucket.get(key);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    computeRateBucket.set(key, { count: 1, windowStart: now });
    next();
    return;
  }
  entry.count += 1;
  if (entry.count > RATE_MAX_REQUESTS) {
    res.status(429).json({
      status: 'error',
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many compute requests in a short window; please slow down.',
    });
    return;
  }
  next();
}

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use('/api/analytics/benchmark', computeRateLimitMiddleware);
app.use('/api/processes/launch', computeRateLimitMiddleware);
app.use('/api/scheduling/dispatch', computeRateLimitMiddleware);
app.use('/api/mlfq/dispatch', computeRateLimitMiddleware);
app.use('/api/sync/thread-pool', computeRateLimitMiddleware);

// Routes
app.use('/api', healthRouter);
app.use('/api/processes', processRouter);
app.use('/api/scheduling', schedulingRouter);
app.use('/api/mlfq', mlfqRouter);
app.use('/api/sync', syncRouter);
app.use('/api/deadlocks', deadlockRouter);
app.use('/api/memory', memoryRouter);
app.use('/api/disk', diskRouter);
app.use('/api/files', filesRouter);
app.use('/api/telemetry', telemetryRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/workloads', workloadsRouter);
app.use('/api/system', systemRouter);

// Socket.io handlers
io.on('connection', (socket) => {
  console.log(`[Socket.io] Client connected: ${socket.id}`);

  // Phase 1 ping-pong test over WebSocket
  socket.on('ping', (data) => {
    socket.emit('pong', {
      ...data,
      serverTime: new Date().toISOString(),
      serverAck: 'WebSocket channel open and responsive',
    });
  });

  socket.on('disconnect', () => {
    console.log(`[Socket.io] Client disconnected: ${socket.id}`);
  });
});

// Centralized error handling (including malformed JSON rejection)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      status: 'error',
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body',
    });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({
      status: 'error',
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds 1MB security limit',
    });
    return;
  }
  console.error('[NexSys Server Error]:', err?.message || err);
  res.status(500).json({
    status: 'error',
    message: err?.message || 'Internal Server Error',
  });
});

// Initialize database & start server
try {
  getDatabase();
  console.log('[Database] SQLite connected & schema migrations applied successfully.');

  server.listen(CONFIG.PORT, () => {
    console.log(`[NexSys] Backend Control Plane running on http://localhost:${CONFIG.PORT}`);
    TelemetryService.startPolling(1000);
  });

  const shutdown = () => {
    TelemetryService.stopPolling();
    server.close();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  console.error('[NexSys] Fatal startup error:', error);
  process.exit(1);
}

export { app, server };
