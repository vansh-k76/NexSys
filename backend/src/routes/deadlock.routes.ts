import { Router } from 'express';
import { DeadlockController } from '../controllers/deadlock.controller.js';

export const deadlockRouter = Router();

deadlockRouter.post('/bankers/safety', DeadlockController.bankersSafety);
deadlockRouter.post('/bankers/request', DeadlockController.bankersRequest);
deadlockRouter.post('/detect', DeadlockController.detect);

