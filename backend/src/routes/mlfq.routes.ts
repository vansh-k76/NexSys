import { Router } from 'express';
import { MlfqController } from '../controllers/mlfq.controller.js';

export const mlfqRouter = Router();

mlfqRouter.post('/simulate', MlfqController.simulate);
mlfqRouter.post('/compare', MlfqController.compare);
mlfqRouter.post('/priority-inheritance', MlfqController.priorityInheritance);
mlfqRouter.post('/dispatch', MlfqController.dispatch);
