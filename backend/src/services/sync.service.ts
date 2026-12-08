import crypto from 'crypto';
import { Worker } from 'worker_threads';
import { EngineBridge } from './engine_bridge.js';
import { ProcessRepository } from '../repositories/process.repository.js';
import { SyncRepository } from '../repositories/sync.repository.js';
import { emitSocketEvent, emitSystemNotification } from './socket_hub.js';
import {
  DiningPhilosophersInput,
  ProducerConsumerInput,
  RaceConditionInput,
  ReadersWritersInput,
  ThreadPoolInput,
} from '../validators/sync.validator.js';

function countPrimesSequential(limit: number): { primes: number; durationMs: number } {
  const start = process.hrtime.bigint();
  let count = 0;
  for (let n = 2; n <= limit; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) {
      if (n % d === 0) {
        prime = false;
        break;
      }
    }
    if (prime) count++;
  }
  const durationMs = Math.max(1, Number((process.hrtime.bigint() - start) / 1000000n));
  return { primes: count, durationMs };
}

export class SyncService {
  private static recordAndEmitEvent(
    workloadId: string,
    runId: string,
    eventType: string,
    resourceName: string,
    payload: Record<string, unknown>
  ): void {
    const threadId = payload.thread_id ? String(payload.thread_id) : payload.threadId ? String(payload.threadId) : null;
    SyncRepository.insertSyncEvent({
      id: `se-${crypto.randomUUID().slice(0, 10)}`,
      runId,
      threadId,
      eventType,
      resourceName,
      details: payload,
    });
    emitSocketEvent('thread:event', {
      workloadId,
      runId,
      eventType,
      resourceName,
      timestamp: new Date().toISOString(),
      ...payload,
    });
  }

  private static handleNativeEvent(
    workloadId: string,
    runId: string,
    eventName: string,
    data: Record<string, unknown>
  ): void {
    const threadId = String(data.thread_id || '0x0');
    const taskIndex = typeof data.task_index === 'number' ? data.task_index : 0;

    if (eventName === 'THREAD_STARTED') {
      SyncRepository.upsertThread({
        id: `thr-${workloadId}-${threadId}-${taskIndex}`,
        workloadId,
        pthreadId: threadId,
        taskIndex,
        state: 'RUNNING',
      });
    } else if (eventName === 'THREAD_JOINED') {
      SyncRepository.upsertThread({
        id: `thr-${workloadId}-${threadId}-${taskIndex}`,
        workloadId,
        pthreadId: threadId,
        taskIndex,
        state: 'TERMINATED',
        durationMs: typeof data.duration_ms === 'number' ? data.duration_ms : 1,
        completed: true,
      });
    }

    const resource = String(data.resource || data.role || 'sync_resource');
    this.recordAndEmitEvent(workloadId, runId, eventName, resource, data);

    if (eventName === 'BUFFER_PRODUCED' || eventName === 'BUFFER_CONSUMED') {
      emitSocketEvent('sync:state', {
        problem: 'PROD_CONS',
        workloadId,
        buffer: data.buffer || [],
        count: data.count ?? 0,
        capacity: data.capacity ?? 0,
        event: eventName,
        item: data.item,
      });
    } else if (eventName === 'PHILOSOPHER_EATING' || eventName === 'PHILOSOPHER_THINKING') {
      emitSocketEvent('sync:state', {
        problem: 'DINING_PHIL',
        workloadId,
        philosopher: data.philosopher,
        state: eventName === 'PHILOSOPHER_EATING' ? 'EATING' : 'THINKING',
      });
    }
  }

  public static async runThreadPool(input: ThreadPoolInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-thr-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_PTHREAD_ENGINE' : 'NODE_WORKER_THREADS';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Thread Pool (${input.numThreads} threads)`,
      type: 'THREAD_POOL',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const res = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'THREAD_POOL',
            workload_id: workloadId,
            params: input,
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, runId, eventName, payload)
        );
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'THREADS_JOINED');
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        return { ...res, workloadId, runId, executionMode };
      }

      const seq = countPrimesSequential(input.workUnits);
      const chunk = Math.floor(input.workUnits / input.numThreads);

      const workerScript = `
        const { parentPort, workerData, threadId } = require('worker_threads');
        const { rangeStart, rangeEnd, taskIndex } = workerData;
        const t0 = process.hrtime.bigint();
        let primes = 0;
        for (let n = Math.max(2, rangeStart); n <= rangeEnd; n++) {
          let isPrime = true;
          for (let d = 2; d * d <= n; d++) {
            if (n % d === 0) { isPrime = false; break; }
          }
          if (isPrime) primes++;
        }
        const durationMs = Math.max(1, Number((process.hrtime.bigint() - t0) / 1000000n));
        parentPort.postMessage({ threadId: 'wt-' + threadId, taskIndex, rangeStart, rangeEnd, primesFound: primes, durationMs });
      `;

      const parStartNs = process.hrtime.bigint();
      const workerPromises = Array.from({ length: input.numThreads }, (_, idx) => {
        const rangeStart = idx === 0 ? 2 : idx * chunk + 1;
        const rangeEnd = idx === input.numThreads - 1 ? input.workUnits : (idx + 1) * chunk;
        return new Promise<Record<string, unknown>>((resolve, reject) => {
          const w = new Worker(workerScript, {
            eval: true,
            workerData: { rangeStart, rangeEnd, taskIndex: idx },
          });
          const tidLabel = `wt-${w.threadId}`;
          SyncRepository.upsertThread({
            id: `thr-${workloadId}-${idx}`,
            workloadId,
            pthreadId: tidLabel,
            taskIndex: idx,
            state: 'RUNNING',
          });
          this.recordAndEmitEvent(workloadId, runId, 'THREAD_STARTED', 'worker_pool', {
            threadId: tidLabel,
            taskIndex: idx,
            rangeStart,
            rangeEnd,
          });

          w.on('message', (msg: Record<string, unknown>) => {
            const dur = Number(msg.durationMs || 1);
            SyncRepository.upsertThread({
              id: `thr-${workloadId}-${idx}`,
              workloadId,
              pthreadId: String(msg.threadId),
              taskIndex: idx,
              state: 'TERMINATED',
              durationMs: dur,
              completed: true,
            });
            this.recordAndEmitEvent(workloadId, runId, 'THREAD_JOINED', 'worker_pool', msg);
            resolve(msg);
          });
          w.on('error', reject);
        });
      });

      const threads = await Promise.all(workerPromises);
      const parallelMs = Math.max(1, Number((process.hrtime.bigint() - parStartNs) / 1000000n));
      const parallelPrimes = threads.reduce((acc, t) => acc + Number(t.primesFound || 0), 0);
      const speedupFactor = Math.round((seq.durationMs / parallelMs) * 100) / 100;

      ProcessRepository.completeExecutionRun(runId, 'COMPLETED', parallelMs, 'THREADS_JOINED');
      ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
      emitSystemNotification({
        category: 'WORKLOAD_COMPLETED',
        severity: 'success',
        title: 'Thread Pool Joined',
        message: `${input.numThreads} worker threads finished in ${parallelMs}ms (${speedupFactor}x speedup).`,
        workloadId,
      });

      return {
        workloadId,
        runId,
        executionMode,
        numThreads: input.numThreads,
        workUnits: input.workUnits,
        sequentialPrimes: seq.primes,
        parallelPrimes,
        sequentialMs: seq.durationMs,
        parallelMs,
        speedupFactor,
        threads,
      };
    } catch (error: any) {
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      throw error;
    }
  }

  public static async runRaceCondition(input: RaceConditionInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-race-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_PTHREAD_ENGINE' : 'NODE_WORKER_THREADS';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Race Condition (${input.synchronized ? 'Mutex' : 'Unsync'} x${input.numThreads})`,
      type: 'RACE_CONDITION',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const res = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'RACE_CONDITION',
            workload_id: workloadId,
            params: input,
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, runId, eventName, payload)
        );
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'RACE_TEST_DONE');
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        return { ...res, workloadId, runId, executionMode };
      }

      // SharedArrayBuffer: [0]=counter, [1]=mutex (0=unlocked,1=locked), [2]=readyCount, [3]=goFlag
      const sab = new SharedArrayBuffer(16);
      const ctrl = new Int32Array(sab);

      const workerScript = `
        const { parentPort, workerData, threadId } = require('worker_threads');
        const ctrl = new Int32Array(workerData.sab);
        const { iterations, synchronized, numThreads, taskIndex } = workerData;

        // Barrier: wait until all OS threads are spawned and ready to maximize real concurrency
        Atomics.add(ctrl, 2, 1);
        Atomics.notify(ctrl, 2);
        while (Atomics.load(ctrl, 3) === 0) {
          Atomics.wait(ctrl, 3, 0, 50);
        }

        const t0 = process.hrtime.bigint();
        if (synchronized) {
          for (let i = 0; i < iterations; i++) {
            while (Atomics.compareExchange(ctrl, 1, 0, 1) !== 0) {
              Atomics.wait(ctrl, 1, 1, 1);
            }
            ctrl[0] = ctrl[0] + 1;
            Atomics.store(ctrl, 1, 0);
            Atomics.notify(ctrl, 1, 1);
          }
        } else {
          for (let i = 0; i < iterations; i++) {
            const cur = ctrl[0];
            let spin = cur;
            for (let k = 0; k < 180; k++) {
              spin = (spin + 1) - 1;
            }
            ctrl[0] = spin + 1;
          }
        }
        const durationMs = Math.max(1, Number((process.hrtime.bigint() - t0) / 1000000n));
        parentPort.postMessage({ pthreadId: 'wt-' + threadId, taskIndex, durationMs });
      `;

      const t0 = Date.now();
      const workers: Worker[] = [];
      const workerPromises = Array.from({ length: input.numThreads }, (_, idx) => {
        return new Promise<Record<string, unknown>>((resolve, reject) => {
          const w = new Worker(workerScript, {
            eval: true,
            workerData: {
              sab,
              iterations: input.iterationsPerThread,
              synchronized: input.synchronized,
              numThreads: input.numThreads,
              taskIndex: idx,
            },
          });
          workers.push(w);
          const tidLabel = `wt-${w.threadId}`;
          SyncRepository.upsertThread({
            id: `thr-${workloadId}-${idx}`,
            workloadId,
            pthreadId: tidLabel,
            taskIndex: idx,
            state: 'RUNNING',
          });
          this.recordAndEmitEvent(workloadId, runId, 'THREAD_STARTED', 'shared_counter', {
            threadId: tidLabel,
            taskIndex: idx,
            synchronized: input.synchronized,
          });
          if (input.synchronized) {
            this.recordAndEmitEvent(workloadId, runId, 'LOCK_ACQUIRED', 'atomics_mutex', {
              threadId: tidLabel,
            });
          }

          w.on('message', (msg: Record<string, unknown>) => {
            SyncRepository.upsertThread({
              id: `thr-${workloadId}-${idx}`,
              workloadId,
              pthreadId: String(msg.pthreadId),
              taskIndex: idx,
              state: 'TERMINATED',
              durationMs: Number(msg.durationMs || 1),
              completed: true,
            });
            if (input.synchronized) {
              this.recordAndEmitEvent(workloadId, runId, 'LOCK_RELEASED', 'atomics_mutex', {
                threadId: msg.pthreadId,
              });
            }
            this.recordAndEmitEvent(workloadId, runId, 'THREAD_JOINED', 'shared_counter', msg);
            resolve(msg);
          });
          w.on('error', reject);
        });
      });

      // Wait briefly until all workers hit the barrier, then release all threads simultaneously
      const waitBarrierStart = Date.now();
      while (Atomics.load(ctrl, 2) < input.numThreads && Date.now() - waitBarrierStart < 3000) {
        await new Promise((r) => setTimeout(r, 10));
      }
      Atomics.store(ctrl, 3, 1);
      Atomics.notify(ctrl, 3);

      const threads = await Promise.all(workerPromises);
      const durationMs = Math.max(1, Date.now() - t0);
      const expectedCount = input.numThreads * input.iterationsPerThread;
      const actualCount = ctrl[0];
      const missedUpdates = expectedCount - actualCount;

      ProcessRepository.completeExecutionRun(runId, 'COMPLETED', durationMs, 'RACE_TEST_DONE');
      ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

      return {
        workloadId,
        runId,
        executionMode,
        synchronized: input.synchronized,
        numThreads: input.numThreads,
        iterationsPerThread: input.iterationsPerThread,
        expectedCount,
        actualCount,
        missedUpdates,
        raceDetected: missedUpdates !== 0,
        durationMs,
        threads,
      };
    } catch (error: any) {
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      throw error;
    }
  }

  public static async runProducerConsumer(input: ProducerConsumerInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-pc-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_PTHREAD_ENGINE' : 'NODE_WORKER_THREADS';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Producer-Consumer (buf=${input.bufferSize}, P=${input.producers}, C=${input.consumers})`,
      type: 'PRODUCER_CONSUMER',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const res = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'PRODUCER_CONSUMER',
            workload_id: workloadId,
            params: input,
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, runId, eventName, payload)
        );
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'PC_COMPLETED');
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        return { ...res, workloadId, runId, executionMode };
      }

      // SharedArrayBuffer layout:
      // [0]=mutex, [1]=emptySem, [2]=fullSem, [3]=head, [4]=tail, [5]=count, [6]=produced, [7]=consumed
      // [8 .. 8+capacity-1] = buffer slots
      const sab = new SharedArrayBuffer((8 + input.bufferSize) * 4);
      const ctrl = new Int32Array(sab);
      ctrl[1] = input.bufferSize; // empty semaphore
      ctrl[2] = 0; // full semaphore

      const totalTarget = input.producers * input.itemsPerProducer;
      const baseConsume = Math.floor(totalTarget / input.consumers);
      const extraConsume = totalTarget % input.consumers;

      const workerScript = `
        const { parentPort, workerData, threadId } = require('worker_threads');
        const ctrl = new Int32Array(workerData.sab);
        const { role, index, items, capacity, delayMs } = workerData;
        const tid = 'wt-' + threadId;
        const sleep = (ms) => {
          const end = Date.now() + ms;
          while (Date.now() < end) {}
        };
        const lockMutex = () => {
          while (Atomics.compareExchange(ctrl, 0, 0, 1) !== 0) {
            Atomics.wait(ctrl, 0, 1, 2);
          }
        };
        const unlockMutex = () => {
          Atomics.store(ctrl, 0, 0);
          Atomics.notify(ctrl, 0, 1);
        };
        const semWait = (slot) => {
          while (true) {
            const cur = Atomics.load(ctrl, slot);
            if (cur > 0) {
              if (Atomics.compareExchange(ctrl, slot, cur, cur - 1) === cur) return;
            } else {
              parentPort.postMessage({ type: 'EVT', event: 'WAITING_SEMAPHORE', threadId: tid, resource: slot === 1 ? 'sem_empty_slots' : 'sem_full_slots' });
              Atomics.wait(ctrl, slot, 0, 10);
            }
          }
        };
        const semPost = (slot) => {
          Atomics.add(ctrl, slot, 1);
          Atomics.notify(ctrl, slot, 1);
        };
        const readBuffer = () => Array.from(ctrl.slice(8, 8 + capacity));

        parentPort.postMessage({ type: 'EVT', event: 'THREAD_STARTED', threadId: tid, role, taskIndex: index });
        const t0 = Date.now();
        for (let i = 0; i < items; i++) {
          if (role === 'PRODUCER') {
            semWait(1);
            lockMutex();
            const val = (index + 1) * 100 + (i + 1);
            const tail = ctrl[4];
            ctrl[8 + tail] = val;
            ctrl[4] = (tail + 1) % capacity;
            ctrl[5] += 1;
            ctrl[6] += 1;
            const snap = readBuffer();
            const cnt = ctrl[5];
            unlockMutex();
            parentPort.postMessage({ type: 'EVT', event: 'BUFFER_PRODUCED', threadId: tid, item: val, buffer: snap, count: cnt, capacity });
            semPost(2);
          } else {
            semWait(2);
            lockMutex();
            const head = ctrl[3];
            const val = ctrl[8 + head];
            ctrl[8 + head] = 0;
            ctrl[3] = (head + 1) % capacity;
            ctrl[5] -= 1;
            ctrl[7] += 1;
            const snap = readBuffer();
            const cnt = ctrl[5];
            unlockMutex();
            parentPort.postMessage({ type: 'EVT', event: 'BUFFER_CONSUMED', threadId: tid, item: val, buffer: snap, count: cnt, capacity });
            semPost(1);
          }
          sleep(delayMs);
        }
        parentPort.postMessage({ type: 'DONE', threadId: tid, role, taskIndex: index, durationMs: Math.max(1, Date.now() - t0) });
      `;

      const launchWorker = (role: 'PRODUCER' | 'CONSUMER', index: number, items: number) =>
        new Promise<void>((resolve, reject) => {
          const w = new Worker(workerScript, {
            eval: true,
            workerData: { sab, role, index, items, capacity: input.bufferSize, delayMs: input.delayMs },
          });
          const taskIndex = role === 'PRODUCER' ? index : input.producers + index;
          w.on('message', (msg: any) => {
            if (msg.type === 'EVT') {
              if (msg.event === 'THREAD_STARTED') {
                SyncRepository.upsertThread({
                  id: `thr-${workloadId}-${taskIndex}`,
                  workloadId,
                  pthreadId: msg.threadId,
                  taskIndex,
                  state: 'RUNNING',
                });
              }
              this.recordAndEmitEvent(workloadId, runId, msg.event, msg.resource || 'bounded_buffer', msg);
              if (msg.event === 'BUFFER_PRODUCED' || msg.event === 'BUFFER_CONSUMED') {
                emitSocketEvent('sync:state', {
                  problem: 'PROD_CONS',
                  workloadId,
                  buffer: msg.buffer,
                  count: msg.count,
                  capacity: msg.capacity,
                  event: msg.event,
                  item: msg.item,
                });
              }
            } else if (msg.type === 'DONE') {
              SyncRepository.upsertThread({
                id: `thr-${workloadId}-${taskIndex}`,
                workloadId,
                pthreadId: msg.threadId,
                taskIndex,
                state: 'TERMINATED',
                durationMs: msg.durationMs,
                completed: true,
              });
              this.recordAndEmitEvent(workloadId, runId, 'THREAD_JOINED', 'bounded_buffer', msg);
              resolve();
            }
          });
          w.on('error', reject);
        });

      const tasks: Promise<void>[] = [];
      for (let i = 0; i < input.producers; i++) tasks.push(launchWorker('PRODUCER', i, input.itemsPerProducer));
      for (let i = 0; i < input.consumers; i++) {
        tasks.push(launchWorker('CONSUMER', i, baseConsume + (i < extraConsume ? 1 : 0)));
      }
      await Promise.all(tasks);

      const durationMs = Math.max(1, Date.now() - startedAt);
      const producedTotal = ctrl[6];
      const consumedTotal = ctrl[7];
      const finalBufferCount = ctrl[5];
      const integrityVerified = producedTotal === consumedTotal && finalBufferCount === 0;

      ProcessRepository.completeExecutionRun(runId, 'COMPLETED', durationMs, 'PC_COMPLETED');
      ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

      return {
        workloadId,
        runId,
        executionMode,
        bufferSize: input.bufferSize,
        producers: input.producers,
        consumers: input.consumers,
        producedTotal,
        consumedTotal,
        finalBufferCount,
        integrityVerified,
        durationMs,
      };
    } catch (error: any) {
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      throw error;
    }
  }

  public static async runReadersWriters(input: ReadersWritersInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-rw-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_PTHREAD_ENGINE' : 'NODE_WORKER_THREADS';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Readers-Writers (R=${input.readers}, W=${input.writers})`,
      type: 'READERS_WRITERS',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const res = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'READERS_WRITERS',
            workload_id: workloadId,
            params: input,
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, runId, eventName, payload)
        );
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'RW_COMPLETED');
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        return { ...res, workloadId, runId, executionMode };
      }

      // SharedArrayBuffer: [0]=rwStateMutex, [1]=activeReaders, [2]=writerActive, [3]=sharedValue
      const sab = new SharedArrayBuffer(16);
      const ctrl = new Int32Array(sab);

      const workerScript = `
        const { parentPort, workerData, threadId } = require('worker_threads');
        const ctrl = new Int32Array(workerData.sab);
        const { isWriter, index, iterations, delayMs } = workerData;
        const tid = 'wt-' + threadId;
        const sleep = (ms) => {
          const end = Date.now() + ms;
          while (Date.now() < end) {}
        };
        const lockState = () => {
          while (Atomics.compareExchange(ctrl, 0, 0, 1) !== 0) Atomics.wait(ctrl, 0, 1, 1);
        };
        const unlockState = () => {
          Atomics.store(ctrl, 0, 0);
          Atomics.notify(ctrl, 0, 1);
        };

        parentPort.postMessage({ type: 'EVT', event: 'THREAD_STARTED', threadId: tid, role: isWriter ? 'WRITER' : 'READER', taskIndex: index });
        const t0 = Date.now();
        for (let i = 0; i < iterations; i++) {
          if (isWriter) {
            while (true) {
              lockState();
              if (ctrl[1] === 0 && ctrl[2] === 0) {
                ctrl[2] = 1;
                unlockState();
                break;
              }
              unlockState();
              sleep(2);
            }
            ctrl[3] += 1;
            const val = ctrl[3];
            parentPort.postMessage({ type: 'EVT', event: 'LOCK_ACQUIRED', threadId: tid, resource: 'rwlock_write', value: val });
            sleep(delayMs);
            lockState();
            ctrl[2] = 0;
            unlockState();
            parentPort.postMessage({ type: 'EVT', event: 'LOCK_RELEASED', threadId: tid, resource: 'rwlock_write' });
          } else {
            while (true) {
              lockState();
              if (ctrl[2] === 0) {
                ctrl[1] += 1;
                const readersNow = ctrl[1];
                const val = ctrl[3];
                unlockState();
                parentPort.postMessage({ type: 'EVT', event: 'LOCK_ACQUIRED', threadId: tid, resource: 'rwlock_read', activeReaders: readersNow, value: val });
                break;
              }
              unlockState();
              sleep(2);
            }
            sleep(delayMs);
            lockState();
            ctrl[1] -= 1;
            unlockState();
            parentPort.postMessage({ type: 'EVT', event: 'LOCK_RELEASED', threadId: tid, resource: 'rwlock_read' });
          }
        }
        parentPort.postMessage({ type: 'DONE', threadId: tid, role: isWriter ? 'WRITER' : 'READER', taskIndex: index, durationMs: Math.max(1, Date.now() - t0) });
      `;

      let maxConcurrentReaders = 0;
      const launchRw = (isWriter: boolean, index: number) =>
        new Promise<void>((resolve, reject) => {
          const w = new Worker(workerScript, {
            eval: true,
            workerData: { sab, isWriter, index, iterations: input.iterations, delayMs: input.delayMs },
          });
          const taskIndex = isWriter ? input.readers + index : index;
          w.on('message', (msg: any) => {
            if (msg.type === 'EVT') {
              if (msg.event === 'THREAD_STARTED') {
                SyncRepository.upsertThread({
                  id: `thr-${workloadId}-${taskIndex}`,
                  workloadId,
                  pthreadId: msg.threadId,
                  taskIndex,
                  state: 'RUNNING',
                });
              }
              if (typeof msg.activeReaders === 'number' && msg.activeReaders > maxConcurrentReaders) {
                maxConcurrentReaders = msg.activeReaders;
              }
              this.recordAndEmitEvent(workloadId, runId, msg.event, msg.resource || 'rwlock', msg);
            } else if (msg.type === 'DONE') {
              SyncRepository.upsertThread({
                id: `thr-${workloadId}-${taskIndex}`,
                workloadId,
                pthreadId: msg.threadId,
                taskIndex,
                state: 'TERMINATED',
                durationMs: msg.durationMs,
                completed: true,
              });
              this.recordAndEmitEvent(workloadId, runId, 'THREAD_JOINED', 'rwlock', msg);
              resolve();
            }
          });
          w.on('error', reject);
        });

      const tasks: Promise<void>[] = [];
      for (let i = 0; i < input.readers; i++) tasks.push(launchRw(false, i));
      for (let i = 0; i < input.writers; i++) tasks.push(launchRw(true, i));
      await Promise.all(tasks);

      const durationMs = Math.max(1, Date.now() - startedAt);
      const expectedFinalValue = input.writers * input.iterations;
      const actualFinalValue = ctrl[3];

      ProcessRepository.completeExecutionRun(runId, 'COMPLETED', durationMs, 'RW_COMPLETED');
      ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

      return {
        workloadId,
        runId,
        executionMode,
        readers: input.readers,
        writers: input.writers,
        iterations: input.iterations,
        expectedFinalValue,
        actualFinalValue,
        maxConcurrentReaders,
        integrityVerified: actualFinalValue === expectedFinalValue,
        durationMs,
      };
    } catch (error: any) {
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      throw error;
    }
  }

  public static async runDiningPhilosophers(input: DiningPhilosophersInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-phil-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_PTHREAD_ENGINE' : 'NODE_WORKER_THREADS';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Dining Philosophers (N=${input.philosophers}, ${input.strategy})`,
      type: 'DINING_PHILOSOPHERS',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const res = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'DINING_PHILOSOPHERS',
            workload_id: workloadId,
            params: input,
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, runId, eventName, payload)
        );
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'PHILOSOPHERS_DONE');
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        return { ...res, workloadId, runId, executionMode };
      }

      const sab = new SharedArrayBuffer(input.philosophers * 4);
      const workerScript = `
        const { parentPort, workerData, threadId } = require('worker_threads');
        const forks = new Int32Array(workerData.sab);
        const { id, n, rounds, strategy, delayMs } = workerData;
        const tid = 'wt-' + threadId;
        const sleep = (ms) => {
          const end = Date.now() + ms;
          while (Date.now() < end) {}
        };
        const acquireFork = (f) => {
          while (Atomics.compareExchange(forks, f, 0, 1) !== 0) {
            Atomics.wait(forks, f, 1, 2);
          }
        };
        const releaseFork = (f) => {
          Atomics.store(forks, f, 0);
          Atomics.notify(forks, f, 1);
        };

        const left = id;
        const right = (id + 1) % n;
        let first = left, second = right;
        if (strategy === 'RESOURCE_HIERARCHY') {
          first = Math.min(left, right);
          second = Math.max(left, right);
        } else if (id % 2 === 1) {
          first = right;
          second = left;
        }

        parentPort.postMessage({ type: 'EVT', event: 'THREAD_STARTED', threadId: tid, philosopher: id });
        const t0 = Date.now();
        let mealsEaten = 0;
        for (let r = 0; r < rounds; r++) {
          parentPort.postMessage({ type: 'EVT', event: 'PHILOSOPHER_THINKING', threadId: tid, philosopher: id, round: r + 1 });
          sleep(Math.max(5, Math.floor(delayMs / 2)));
          acquireFork(first);
          parentPort.postMessage({ type: 'EVT', event: 'LOCK_ACQUIRED', threadId: tid, philosopher: id, resource: 'fork_' + first });
          acquireFork(second);
          parentPort.postMessage({ type: 'EVT', event: 'LOCK_ACQUIRED', threadId: tid, philosopher: id, resource: 'fork_' + second });
          parentPort.postMessage({ type: 'EVT', event: 'PHILOSOPHER_EATING', threadId: tid, philosopher: id, round: r + 1 });
          mealsEaten++;
          sleep(delayMs);
          releaseFork(second);
          releaseFork(first);
          parentPort.postMessage({ type: 'EVT', event: 'LOCK_RELEASED', threadId: tid, philosopher: id, resource: 'forks_' + first + '_' + second });
        }
        parentPort.postMessage({ type: 'DONE', threadId: tid, philosopher: id, mealsEaten, durationMs: Math.max(1, Date.now() - t0) });
      `;

      const summary = await Promise.all(
        Array.from({ length: input.philosophers }, (_, id) => {
          return new Promise<{ philosopher: number; mealsEaten: number }>((resolve, reject) => {
            const w = new Worker(workerScript, {
              eval: true,
              workerData: {
                sab,
                id,
                n: input.philosophers,
                rounds: input.rounds,
                strategy: input.strategy,
                delayMs: input.delayMs,
              },
            });
            w.on('message', (msg: any) => {
              if (msg.type === 'EVT') {
                if (msg.event === 'THREAD_STARTED') {
                  SyncRepository.upsertThread({
                    id: `thr-${workloadId}-${id}`,
                    workloadId,
                    pthreadId: msg.threadId,
                    taskIndex: id,
                    state: 'RUNNING',
                  });
                }
                this.recordAndEmitEvent(workloadId, runId, msg.event, msg.resource || `philosopher_${id}`, msg);
                if (msg.event === 'PHILOSOPHER_EATING' || msg.event === 'PHILOSOPHER_THINKING') {
                  emitSocketEvent('sync:state', {
                    problem: 'DINING_PHIL',
                    workloadId,
                    philosopher: msg.philosopher,
                    state: msg.event === 'PHILOSOPHER_EATING' ? 'EATING' : 'THINKING',
                  });
                }
              } else if (msg.type === 'DONE') {
                SyncRepository.upsertThread({
                  id: `thr-${workloadId}-${id}`,
                  workloadId,
                  pthreadId: msg.threadId,
                  taskIndex: id,
                  state: 'TERMINATED',
                  durationMs: msg.durationMs,
                  completed: true,
                });
                this.recordAndEmitEvent(workloadId, runId, 'THREAD_JOINED', `philosopher_${id}`, msg);
                resolve({ philosopher: id, mealsEaten: msg.mealsEaten });
              }
            });
            w.on('error', reject);
          });
        })
      );

      const durationMs = Math.max(1, Date.now() - startedAt);
      const totalMealsEaten = summary.reduce((acc, s) => acc + s.mealsEaten, 0);

      ProcessRepository.completeExecutionRun(runId, 'COMPLETED', durationMs, 'PHILOSOPHERS_DONE');
      ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

      return {
        workloadId,
        runId,
        executionMode,
        philosophers: input.philosophers,
        rounds: input.rounds,
        strategy: input.strategy,
        totalMealsEaten,
        deadlockFree: totalMealsEaten === input.philosophers * input.rounds,
        durationMs,
        summary,
      };
    } catch (error: any) {
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      throw error;
    }
  }
}

