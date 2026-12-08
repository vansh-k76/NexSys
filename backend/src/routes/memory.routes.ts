import { Router } from 'express';
import { MemoryController } from '../controllers/memory.controller.js';

export const memoryRouter = Router();

memoryRouter.post('/contiguous/simulate', MemoryController.simulateContiguous);
memoryRouter.post('/contiguous/compare', MemoryController.compareContiguous);
memoryRouter.post('/contiguous/compact', MemoryController.compactContiguous);
memoryRouter.post('/paging/translate', MemoryController.translatePaging);
memoryRouter.post('/page-replacement/simulate', MemoryController.simulatePageReplacement);
memoryRouter.post('/page-replacement/compare', MemoryController.comparePageReplacement);

