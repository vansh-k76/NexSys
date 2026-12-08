import { Router } from 'express';
import { SystemController } from '../controllers/system.controller.js';

export const systemRouter = Router();

systemRouter.get('/settings', SystemController.getSettings);
systemRouter.patch('/settings', SystemController.patchSettings);
systemRouter.get('/notifications', SystemController.getNotifications);
systemRouter.post('/test-event', SystemController.triggerTestNotification);

