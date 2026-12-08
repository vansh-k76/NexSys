import { Request, Response } from 'express';
import { benchmarkRunSchema, historyQuerySchema } from '../validators/analytics.validator.js';
import { AnalyticsService } from '../services/analytics.service.js';

export class AnalyticsController {
  static async runBenchmark(req: Request, res: Response): Promise<void> {
    const parsed = benchmarkRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid benchmark parameters',
        issues: parsed.error.flatten().fieldErrors,
        formErrors: parsed.error.flatten().formErrors,
      });
      return;
    }

    try {
      const data = await AnalyticsService.runBenchmark(parsed.data);
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Benchmark execution failed' });
    }
  }

  static getHistory(req: Request, res: Response): void {
    const parsed = historyQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid history filter query parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const data = AnalyticsService.getHistoricalAnalytics(parsed.data);
    res.json({ status: 'ok', data });
  }

  static exportHistory(req: Request, res: Response): void {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const parsed = historyQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid export query parameters' });
      return;
    }

    const data = AnalyticsService.getHistoricalAnalytics(parsed.data);
    if (format === 'csv') {
      const csv = AnalyticsService.exportCsv(data.records);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nexsys-analytics-history.csv"');
      res.send(csv);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nexsys-analytics-history.json"');
    res.send(JSON.stringify(data, null, 2));
  }
}

