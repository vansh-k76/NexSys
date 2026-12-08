import { Router } from 'express';
import { WorkloadsController } from '../controllers/workloads.controller.js';
import { ProcessController } from '../controllers/process.controller.js';

export const workloadsRouter = Router();

workloadsRouter.get('/', WorkloadsController.listWorkloads);
workloadsRouter.get('/active', WorkloadsController.listActive);
workloadsRouter.get('/threads', WorkloadsController.listThreads);
workloadsRouter.get('/:id', WorkloadsController.getWorkloadDetail);
workloadsRouter.post('/:id/cancel', ProcessController.cancelWorkload);

