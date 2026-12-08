import { Router } from 'express';
import { SyncController } from '../controllers/sync.controller.js';

export const syncRouter = Router();

syncRouter.get('/history', SyncController.history);
syncRouter.post('/thread-pool', SyncController.threadPool);
syncRouter.post('/race-condition', SyncController.raceCondition);
syncRouter.post('/producer-consumer', SyncController.producerConsumer);
syncRouter.post('/readers-writers', SyncController.readersWriters);
syncRouter.post('/dining-philosophers', SyncController.diningPhilosophers);

