import { Router } from 'express';
import { DiskController } from '../controllers/disk.controller.js';

export const diskRouter = Router();

diskRouter.post('/simulate', DiskController.simulate);
diskRouter.post('/compare', DiskController.compare);

