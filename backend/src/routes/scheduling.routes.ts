import { Router } from 'express';
import { SchedulingController } from '../controllers/scheduling.controller.js';

export const schedulingRouter = Router();

schedulingRouter.get('/history', SchedulingController.history);
schedulingRouter.post('/simulate', SchedulingController.simulate);
schedulingRouter.post('/compare', SchedulingController.compare);
schedulingRouter.post('/dispatch', SchedulingController.dispatch);

