import { Router } from 'express';
import { TelemetryController } from '../controllers/telemetry.controller.js';

export const telemetryRouter = Router();

telemetryRouter.get('/current', TelemetryController.current);
telemetryRouter.get('/history', TelemetryController.history);
telemetryRouter.post('/probe', TelemetryController.probeNow);
telemetryRouter.post('/parse-procfs', TelemetryController.parseProcfsFixture);

