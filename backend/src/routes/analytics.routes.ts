import { Router } from 'express';
import { AnalyticsController } from '../controllers/analytics.controller.js';

export const analyticsRouter = Router();

analyticsRouter.post('/benchmark', AnalyticsController.runBenchmark);
analyticsRouter.get('/history', AnalyticsController.getHistory);
analyticsRouter.get('/export', AnalyticsController.exportHistory);

