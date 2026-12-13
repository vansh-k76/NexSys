export interface HealthResponse {
  status: string;
  platform: string;
  hostOs?: string;
  version: string;
  phase?: number;
  timestamp: string;
  services: {
    database: string;
    engineBridge: string;
    executionMode?: 'REAL_LINUX_ENGINE' | 'HOST_SUPERVISOR';
  };
}

export interface PingPongLog {
  id: string;
  type: 'REST' | 'WEBSOCKET';
  timestamp: string;
  latencyMs: number;
  message: string;
}

export interface ProcessRow {
  id: string;
  workload_id: string;
  pid: number;
  ppid: number;
  state: string;
  command: string;
  started_at: string;
  terminated_at: string | null;
  exit_code: number | null;
  cpu_time_ms: number;
  memory_rss_kb: number;
  execution_mode: string;
  duration_ms: number;
  details_json: string;
  workload_name?: string;
  workload_type?: string;
  workload_status?: string;
}

export interface HostProcessRow {
  pid: number;
  ppid?: number;
  name: string;
  memory: string;
  memoryKb?: number;
  cpuPercent?: number;
  session?: string;
  state: string;
  isSystem: boolean;
}

export interface WorkloadRow {
  id: string;
  name: string;
  type: string;
  status: string;
  config_json: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
}

export interface ProcessStreamEvent {
  id: string;
  event: string;
  workloadId?: string;
  pid?: number;
  ppid?: number;
  state?: string;
  message: string;
  timestamp: string;
  executionMode?: string;
}

export interface IpcPipeResult {
  workloadId: string;
  executionMode: string;
  parentPid: number;
  childPid: number;
  transform: string;
  inputPayload: string;
  outputPayload: string;
  bytesWritten: number;
  bytesRead: number;
  integrityVerified: boolean;
  durationUs: number;
  durationMs: number;
  exitCode: number;
}

export interface ZombieOrphanResult {
  workloadId: string;
  executionMode: string;
  isSimulated?: boolean;
  simulationReason?: string;
  mode: string;
  parentPid: number;
  zombie?: {
    pid: number;
    ppid: number;
    observedProcState: string;
    observedStateName: string;
    reapedCleanly: boolean;
    exitCode: number;
    holdMs: number;
  };
  orphan?: {
    pid: number;
    originalPpid: number;
    adoptedPpid: number;
    observedProcState: string;
    selfTerminated: boolean;
    holdMs: number;
  };
}

export type SchedulingAlgorithm =
  | 'FCFS'
  | 'SJF'
  | 'SRTF'
  | 'RR'
  | 'PRIORITY_NP'
  | 'PRIORITY_P';

export interface SchedProcessInput {
  id: string;
  name?: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
}

export interface GanttSegment {
  processId: string;
  processName: string;
  start: number;
  end: number;
  duration: number;
  isIdle: boolean;
}

export interface ReadyQueueSnapshot {
  time: number;
  event: string;
  runningProcessId: string;
  readyQueue: string[];
}

export interface ProcessScheduleMetrics {
  id: string;
  name: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
  startTime: number;
  completionTime: number;
  turnaroundTime: number;
  waitingTime: number;
  responseTime: number;
}

export interface ScheduleAggregateMetrics {
  avgTurnaroundTime: number;
  avgWaitingTime: number;
  avgResponseTime: number;
  totalTime: number;
  idleTime: number;
  contextSwitches: number;
  cpuUtilizationPercent: number;
  throughput: number;
}

export interface ScheduleSimulationResult {
  workloadId?: string;
  algorithm: SchedulingAlgorithm;
  timeQuantum: number | null;
  isSimulated: boolean;
  label: string;
  gantt: GanttSegment[];
  processes: ProcessScheduleMetrics[];
  timeline: ReadyQueueSnapshot[];
  metrics: ScheduleAggregateMetrics;
}

export interface ScheduleComparisonResponse {
  timeQuantum: number;
  comparisons: ScheduleSimulationResult[];
  summary: {
    bestAvgWaitingTime: { algorithm: SchedulingAlgorithm; value: number };
    bestAvgTurnaroundTime: { algorithm: SchedulingAlgorithm; value: number };
    bestAvgResponseTime: { algorithm: SchedulingAlgorithm; value: number };
  };
}

export interface DispatchReport {
  workloadId: string;
  executionMode: string;
  label: string;
  algorithm: SchedulingAlgorithm;
  timeQuantum: number | null;
  burstScaleMs: number;
  totalTheoreticalMs: number;
  totalActualMs: number;
  totalOverheadMs: number;
  simulation: ScheduleSimulationResult;
  slices: Array<{
    sliceIndex: number;
    processId: string;
    processName: string;
    isIdle: boolean;
    osPid: number | null;
    logicalStart: number;
    logicalEnd: number;
    theoreticalDurationMs: number;
    actualWallTimeMs: number;
    varianceMs: number;
  }>;
  processComparison: Array<{
    id: string;
    name: string;
    burstUnits: number;
    theoreticalBurstMs: number;
    actualExecutionMs: number;
    overheadMs: number;
  }>;
}

export interface ThreadPoolResult {
  workloadId: string;
  executionMode: string;
  numThreads: number;
  workUnits: number;
  sequentialPrimes: number;
  parallelPrimes: number;
  sequentialMs: number;
  parallelMs: number;
  speedupFactor: number;
  threads: Array<{
    threadId?: string;
    pthreadId?: string;
    taskIndex: number;
    rangeStart: number;
    rangeEnd: number;
    primesFound: number;
    durationMs: number;
  }>;
}

export interface RaceConditionResult {
  workloadId: string;
  executionMode: string;
  synchronized: boolean;
  numThreads: number;
  iterationsPerThread: number;
  expectedCount: number;
  actualCount: number;
  missedUpdates: number;
  raceDetected: boolean;
  durationMs: number;
}

export interface ProducerConsumerResult {
  workloadId: string;
  executionMode: string;
  bufferSize: number;
  producers: number;
  consumers: number;
  producedTotal: number;
  consumedTotal: number;
  finalBufferCount: number;
  integrityVerified: boolean;
  durationMs: number;
}

export interface ReadersWritersResult {
  workloadId: string;
  executionMode: string;
  readers: number;
  writers: number;
  iterations: number;
  expectedFinalValue: number;
  actualFinalValue: number;
  maxConcurrentReaders?: number;
  integrityVerified: boolean;
  durationMs: number;
}

export interface DiningPhilosophersResult {
  workloadId: string;
  executionMode: string;
  philosophers: number;
  rounds: number;
  strategy: string;
  totalMealsEaten: number;
  deadlockFree: boolean;
  durationMs: number;
  summary: Array<{ philosopher: number; mealsEaten: number }>;
}

export interface SyncThreadEvent {
  id: string;
  eventType: string;
  resourceName: string;
  threadId?: string;
  timestamp: string;
  details: string;
}

export interface SafetyStep {
  stepNumber: number;
  selectedProcessIndex: number | null;
  selectedProcessName: string | null;
  workBefore: number[];
  workAfter: number[];
  needVector: number[] | null;
  allocationVector: number[] | null;
  checkedCandidates: Array<{
    processName: string;
    eligible: boolean;
    reason: string;
  }>;
  description: string;
}

export interface RagGraphData {
  processes: Array<{ id: string; label: string; deadlocked?: boolean }>;
  resources: Array<{ id: string; label: string; totalInstances: number; availableInstances: number }>;
  edges: Array<{
    id: string;
    from: string;
    to: string;
    kind: 'ALLOCATION' | 'REQUEST';
    count: number;
    inCycle?: boolean;
  }>;
}

export interface BankersSafetyResult {
  isSimulated: boolean;
  label: string;
  isSafe: boolean;
  safeSequence: string[];
  unfinishedProcesses: string[];
  processNames: string[];
  resourceNames: string[];
  allocation: number[][];
  max: number[][];
  need: number[][];
  available: number[];
  steps: SafetyStep[];
  explanation: string;
  ragData: RagGraphData;
}

export interface BankersRequestResult {
  granted: boolean;
  decision: string;
  processName: string;
  request: number[];
  reason: string;
  safetyResult: BankersSafetyResult;
}

export interface DeadlockDetectionResult {
  deadlockDetected: boolean;
  detectionMethod: string;
  isSingleInstanceSystem: boolean;
  deadlockedProcesses: string[];
  safeReductionOrder: string[];
  processNames: string[];
  resourceNames: string[];
  totalInstances: number[];
  available: number[];
  allocation: number[][];
  request: number[][];
  waitForEdges: Array<{ from: string; to: string; resource: string }>;
  cycles: string[][];
  steps: SafetyStep[];
  explanation: string;
  ragData: RagGraphData;
}

export interface MemoryBlock {
  id: string;
  start: number;
  size: number;
  status: 'FREE' | 'ALLOCATED';
  processName?: string;
  requestedSize?: number;
  internalFragmentation?: number;
}

export interface ContiguousAllocationStep {
  processName: string;
  requestedSize: number;
  allocated: boolean;
  blockId: string | null;
  startAddress: number | null;
  partitionSize: number | null;
  internalFragmentation: number;
  reason: string;
}

export interface ContiguousSimulationResult {
  isSimulated: boolean;
  label: string;
  algorithm: 'FIRST_FIT' | 'BEST_FIT' | 'WORST_FIT';
  partitionMode: 'DYNAMIC' | 'FIXED';
  totalMemory: number;
  allocatedMemory: number;
  freeMemory: number;
  largestFreeBlock: number;
  internalFragmentation: number;
  externalFragmentation: number;
  coalescedFreeGap: number;
  utilizationPercent: number;
  allocatedCount: number;
  failedCount: number;
  blocks: MemoryBlock[];
  allocations: ContiguousAllocationStep[];
  unallocatedProcesses: Array<{ processName: string; size: number }>;
  compactedPreview: {
    blocks: MemoryBlock[];
    bytesMoved: number;
    holesCoalesced: number;
    largestFreeAfterCompaction: number;
  };
}

export interface CompactionResult {
  beforeBlocks: MemoryBlock[];
  afterBlocks: MemoryBlock[];
  bytesMoved: number;
  holesCoalesced: number;
  totalAllocated: number;
  totalFree: number;
}

export interface PagingTranslationResult {
  isSimulated: boolean;
  label: string;
  logicalAddress: number;
  logicalHex: string;
  pageSize: number;
  offsetBits: number;
  pageNumber: number;
  offset: number;
  twoLevel: {
    outerDirectoryIndex: number;
    innerTableIndex: number;
    innerTableSize: number;
  };
  tlbLookup: {
    hit: boolean;
    matchedFrame: number | null;
  };
  pageTableLookup: {
    accessed: boolean;
    valid: boolean;
    frameNumber: number | null;
    pageFault: boolean;
  };
  physicalAddress: number | null;
  physicalHex: string | null;
  memoryAccessCount: number;
  totalAccessTimeNs: number;
  steps: Array<{ stage: string; detail: string; status: 'HIT' | 'MISS' | 'OK' | 'FAULT' }>;
}

export interface PageReplacementStep {
  stepIndex: number;
  page: number;
  hit: boolean;
  evictedPage: number | null;
  framesAfter: Array<number | null>;
  faultCountSoFar: number;
  hitCountSoFar: number;
  lruOrder?: number[];
  reason: string;
}

export interface PageReplacementResult {
  isSimulated: boolean;
  label: string;
  algorithm: 'FIFO' | 'LRU' | 'OPTIMAL';
  frameCount: number;
  referenceString: number[];
  totalReferences: number;
  pageFaults: number;
  pageHits: number;
  hitRatio: number;
  faultRatio: number;
  steps: PageReplacementStep[];
  beladyAnalysis?: {
    enabled: boolean;
    baselineFrames: number;
    baselineFaults: number;
    expandedFrames: number;
    expandedFaults: number;
    anomalyDetected: boolean;
    explanation: string;
  };
}

export type DiskAlgorithm = 'FCFS' | 'SSTF' | 'SCAN' | 'C_SCAN' | 'LOOK' | 'C_LOOK';

export interface DiskSeekStep {
  stepIndex: number;
  fromCylinder: number;
  toCylinder: number;
  distance: number;
  cumulativeMovement: number;
  isBoundaryOrWrapJump: boolean;
}

export interface DiskSimulationResult {
  isSimulated: boolean;
  label: string;
  algorithm: DiskAlgorithm;
  headStart: number;
  diskSize: number;
  direction: 'UP' | 'DOWN';
  requests: number[];
  seekSequence: number[];
  steps: DiskSeekStep[];
  totalHeadMovement: number;
  averageSeekLength: number;
}

export interface FileMetadata {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  size: number;
  inode: number;
  modeOctal: string;
  modeSymbolic: string;
  uid: number;
  gid: number;
  links: number;
  modifiedAt: string;
  createdAt: string;
}

export interface FileAuditEntry {
  id: string;
  opType: string;
  filePath: string;
  fileSize: number;
  permissions: string | null;
  status: string;
  errorMessage: string | null;
  executedAt: string;
}

export interface HostTelemetrySnapshot {
  timestamp: string;
  source: 'PROCFS_LINUX' | 'NODE_OS_HOST';
  platform: string;
  hostname: string;
  uptimeSec: number;
  cpu: {
    cores: number;
    model: string;
    totalPercent: number;
    userPercent: number;
    systemPercent: number;
    iowaitPercent: number;
    idlePercent: number;
  };
  memory: {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    availableMb: number;
    buffersMb: number;
    cachedMb: number;
    usedPercent: number;
  };
  loadavg: {
    load1m: number;
    load5m: number;
    load15m: number;
    runnableEntities?: number;
    totalEntities?: number;
  };
  rusage: {
    userCpuMs: number;
    systemCpuMs: number;
    maxRssKb: number;
    voluntaryCtxSwitches: number;
    involuntaryCtxSwitches: number;
  };
  workloads: {
    totalWorkloads: number;
    runningWorkloads: number;
    activeProcesses: number;
    activeThreads: number;
    hostProcesses?: number;
    recentQueue: Array<{
      id: string;
      name: string;
      type: string;
      status: string;
      createdAt: string;
    }>;
  };
}

export interface TelemetryHistoryPoint {
  id: number;
  cpuPercent: number;
  memoryUsedMb: number;
  memoryTotalMb: number;
  activeProcesses: number;
  activeThreads: number;
  recordedAt: string;
}

export interface BenchmarkPoint {
  threads: number;
  durationMs: number;
  empiricalSpeedup: number;
  amdahlSpeedup: number;
  idealSpeedup: number;
  efficiencyPercent: number;
  checksum: number;
}

export interface BenchmarkResult {
  workloadId: string;
  runId: string;
  executionMode: string;
  hostCpuCores: number;
  workloadType: 'PRIME_SIEVE' | 'MATRIX_MULTIPLY';
  problemSize: number;
  parallelFraction: number;
  baselineMs: number;
  baselineChecksum: number;
  checksumMatchedAll: boolean;
  peakSpeedup: number;
  points: BenchmarkPoint[];
}

export interface HistoricalAnalyticsResponse {
  summary: {
    totalWorkloads: number;
    completedCount: number;
    failedCount: number;
    cancelledCount: number;
    successRatePercent: number;
    avgDurationMs: number;
    minDurationMs: number;
    maxDurationMs: number;
  };
  availableTypes: string[];
  byType: Array<{
    type: string;
    count: number;
    completed: number;
    failed: number;
    avgDurationMs: number;
  }>;
  schedulingEfficiency: Array<{
    algorithm: string;
    sampleCount: number;
    avgWaitingTime: number;
    avgTurnaroundTime: number;
    avgResponseTime: number;
    avgCpuUtilization: number;
  }>;
  records: Array<{
    workloadId: string;
    name: string;
    type: string;
    status: string;
    createdAt: string;
    completedAt: string | null;
    durationMs: number;
    outcome: string | null;
  }>;
}

export type ThemePreset = 'dark-cyan' | 'high-contrast' | 'emerald-terminal';

export type ActiveRoute =
  | 'overview'
  | 'scheduler'
  | 'mlfq'
  | 'deadlocks'
  | 'memory'
  | 'disk'
  | 'history'
  | 'settings';

export type NotificationCategory =
  | 'WORKLOAD_COMPLETED'
  | 'WORKLOAD_FAILED'
  | 'WORKLOAD_STARTED'
  | 'LOCK_TIMEOUT'
  | 'DEADLOCK_DETECTED'
  | 'SYSTEM_INFO';

export interface SystemNotification {
  id: string;
  category: NotificationCategory;
  severity: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  workloadId?: string;
  timestamp: string;
}

export interface PlatformSettings {
  telemetryEnabled: boolean;
  telemetryIntervalMs: number;
  restFallbackIntervalMs: number;
  theme: ThemePreset;
  toastNotifications: boolean;
  maxHistoryLimit: number;
}

export interface ActiveWorkloadItem {
  id: string;
  name: string;
  type: string;
  status: string;
  started_at: string | null;
  created_at: string;
}

export interface UnifiedWorkloadRecord {
  id: string;
  name: string;
  type: string;
  status: string;
  config_json: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
  process_count: number;
  thread_count: number;
  duration_ms: number | null;
  outcome: string | null;
}

export interface ThreadMonitorRecord {
  id: string;
  workload_id: string;
  pthread_id: string;
  task_index: number;
  state: string;
  started_at: string;
  completed_at: string | null;
  execution_duration_ms: number;
  workload_name?: string;
  workload_type?: string;
  workload_status?: string;
}

// ==========================================
// MLFQ & PRIORITY INHERITANCE (SYNOPSIS LAB)
// ==========================================

export type QueueAlgorithm = 'RR' | 'FCFS' | 'SJF' | 'PRIORITY';

export interface MlfqProcessInput {
  id: string;
  name?: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
  isIoBound?: boolean;
}

export interface MlfqGanttSegment {
  processId: string;
  processName: string;
  queueLevel: number; // 0..3 (-1 for IDLE)
  queueAlgorithm?: QueueAlgorithm | 'IDLE';
  start: number;
  end: number;
  duration: number;
  isIdle: boolean;
}

export interface MlfqQueueItem {
  id: string;
  name: string;
  remainingBurst: number;
  timeSpentInCurrentQueue: number;
  waitingTimeInCurrentQueue: number;
  currentQueue: number;
  priority?: number;
  isIoBound?: boolean;
}

export interface MlfqQueueSnapshot {
  time: number;
  event: string;
  runningProcessId: string;
  runningProcessName: string;
  runningQueueLevel: number;
  runningQueueAlgorithm?: QueueAlgorithm | 'IDLE';
  q0: MlfqQueueItem[];
  q1: MlfqQueueItem[];
  q2: MlfqQueueItem[];
  q3: MlfqQueueItem[];
  queues?: MlfqQueueItem[][];
  details: string;
}

export interface MlfqProcessMetrics {
  id: string;
  name: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
  startTime: number;
  completionTime: number;
  turnaroundTime: number;
  waitingTime: number;
  responseTime: number;
  demotions: number;
  promotions: number;
  finalQueue: number;
}

export interface MlfqAggregateMetrics {
  avgTurnaroundTime: number;
  avgWaitingTime: number;
  avgResponseTime: number;
  totalTime: number;
  idleTime: number;
  contextSwitches: number;
  totalDemotions: number;
  totalPromotions: number;
  cpuUtilizationPercent: number;
  throughput: number;
}

export interface MlfqSimulationResult {
  algorithm: 'MLFQ';
  queueAlgorithms?: QueueAlgorithm[];
  queueQuanta: number[];
  agingThreshold: number;
  isSimulated: true;
  label: 'REAL_TIME_MLFQ_SCHEDULER';
  gantt: MlfqGanttSegment[];
  processes: MlfqProcessMetrics[];
  timeline: MlfqQueueSnapshot[];
  metrics: MlfqAggregateMetrics;
  eventsLog: Array<{
    time: number;
    type: 'ARRIVAL' | 'DISPATCH' | 'PREEMPTION' | 'DEMOTION' | 'AGING_PROMOTION' | 'COMPLETION';
    processId: string;
    message: string;
  }>;
}

export interface MlfqComparisonResponse {
  mlfq: MlfqSimulationResult;
  comparisons: Array<{
    algorithm: string;
    avgWaitingTime: number;
    avgTurnaroundTime: number;
    avgResponseTime: number;
    contextSwitches: number;
    cpuUtilizationPercent: number;
    throughput: number;
  }>;
}

export interface PipSimulationInput {
  enablePriorityInheritance: boolean;
  lowPriorityArrivalTime: number;
  lowPriorityBurstTime: number;
  lowPriorityCriticalStart: number;
  lowPriorityCriticalDuration: number;
  medPriorityArrivalTime: number;
  medPriorityBurstTime: number;
  highPriorityArrivalTime: number;
  highPriorityBurstTime: number;
  highPriorityCriticalDuration: number;
}

export type PipThreadState = 'READY' | 'RUNNING' | 'BLOCKED' | 'NOT_ARRIVED' | 'TERMINATED';

export interface PipGanttSegment {
  threadId: 'TL' | 'TM' | 'TH' | 'IDLE';
  threadName: string;
  start: number;
  end: number;
  duration: number;
  effectivePriority: number;
  state: 'NORMAL_EXEC' | 'CRITICAL_SECTION' | 'BLOCKED_MUTEX' | 'IDLE';
}

export interface PipTimelineSnapshot {
  time: number;
  runningThread: string;
  runningPriority: number;
  mutexLocked: boolean;
  mutexHolder: string | null;
  mutexWaiters: string[];
  threads: Array<{
    id: string;
    name: string;
    basePriority: number;
    effectivePriority: number;
    state: PipThreadState;
    inCritical: boolean;
  }>;
  event: string;
  description: string;
}

export interface PipSimulationResult {
  enablePriorityInheritance: boolean;
  protocolName: string;
  gantt: PipGanttSegment[];
  timeline: PipTimelineSnapshot[];
  metrics: {
    highPriorityBlockingTime: number;
    highPriorityCompletionTime: number;
    totalSimulationTime: number;
    priorityInversionOccurred: boolean;
    priorityInversionDuration: number;
    contextSwitches: number;
    efficiencyGainPercent?: number;
  };
  posixCodeSnippet: string;
  explanation: string[];
}

export interface PipComparisonResponse {
  withoutPip: PipSimulationResult;
  withPip: PipSimulationResult;
  latencyReductionPercent: number;
}


