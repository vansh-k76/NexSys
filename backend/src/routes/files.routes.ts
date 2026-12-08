import { Router } from 'express';
import { FilesController } from '../controllers/files.controller.js';

export const filesRouter = Router();

filesRouter.get('/tree', FilesController.listTree);
filesRouter.get('/read', FilesController.readFile);
filesRouter.post('/create', FilesController.createFile);
filesRouter.post('/write', FilesController.writeFile);
filesRouter.post('/mkdir', FilesController.mkdir);
filesRouter.post('/chmod', FilesController.chmod);
filesRouter.delete('/delete', FilesController.deletePath);
filesRouter.get('/audit', FilesController.auditLog);

