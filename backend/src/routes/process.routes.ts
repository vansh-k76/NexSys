import { Router } from 'express';
import { ProcessController } from '../controllers/process.controller.js';

export const processRouter = Router();

// Monitored process listing & workload details
processRouter.get('/', ProcessController.listProcesses);
processRouter.get('/host', ProcessController.listHostProcesses);
processRouter.post('/host/kill', ProcessController.killHostProcess);
processRouter.get('/workloads/:id', ProcessController.getWorkloadDetail);

// Controlled fork() + execve() + waitpid() launcher (both spec aliases)
processRouter.post('/launch', ProcessController.launchForkExec);
processRouter.post('/fork-exec', ProcessController.launchForkExec);

// POSIX pipe() IPC demo (both spec aliases)
processRouter.post('/ipc-demo', ProcessController.runIpcPipe);
processRouter.post('/ipc-pipe', ProcessController.runIpcPipe);

// Controlled Zombie & Orphan lifecycle demo (both spec aliases)
processRouter.post('/zombie-demo', ProcessController.runZombieOrphan);
processRouter.post('/zombie-orphan', ProcessController.runZombieOrphan);

// Graceful process group cancellation (SIGTERM -> SIGKILL)
processRouter.post('/:id/cancel', ProcessController.cancelWorkload);

