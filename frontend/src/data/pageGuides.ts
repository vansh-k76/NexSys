import { ActiveRoute } from '../types/nexsys';

export interface GuideGlossaryItem {
  term: string;
  plain: string;
}

export interface PageGuideConfig {
  title: string;
  plainSummary: string;
  analogy: string;
  steps: string[];
  glossary: GuideGlossaryItem[];
}

export const PAGE_GUIDES: Record<ActiveRoute, PageGuideConfig> = {
  overview: {
    title: 'How Computer Health Works (Overview)',
    plainSummary:
      'Think of this screen like the dashboard of a car. Instead of speed and fuel, it shows how busy your computer brain (CPU) is, how much desk space (Memory/RAM) apps are using, and what tasks are currently running.',
    analogy:
      'CPU is the chef cooking in the kitchen; RAM (Memory) is the kitchen counter space; Processes & Threads are the active orders currently being prepared.',
    steps: [
      'Watch the circular CPU gauge move in real time (it updates every second automatically).',
      'Click "Sample Now" to force an instant fresh health measurement.',
      'Check the Live PC Host Processes table below to monitor all running apps and services on your machine in real time.',
      'Click "Execute REST Ping" or "Execute WebSocket Ping" to test how fast the webpage talks to the backend server.',
    ],
    glossary: [
      { term: 'CPU User %', plain: 'Time spent running your apps & calculations' },
      { term: 'CPU Sys %', plain: 'Time the operating system kernel spends managing hardware' },
      { term: 'I/O Wait %', plain: 'Time the CPU sits waiting for slow disk or network reads' },
      { term: 'Memory (RAM)', plain: 'Fast temporary workspace cleared when apps close' },
      { term: 'Load Average (1m / 5m)', plain: 'Average number of tasks waiting for CPU attention' },
      { term: 'Ctx Switch', plain: 'How many times the CPU rapidly swapped between different tasks' },
    ],
  },
  mlfq: {
    title: 'Multi-Level Feedback Queue (MLFQ) Scheduler',
    plainSummary:
      'MLFQ is the adaptive scheduling algorithm used by real operating systems (like Linux, Windows, macOS). It uses multiple priority queues with customizable scheduling algorithms (RR, SJF, FCFS, Priority). Short interactive tasks stay at the top (Q0) for instant response, while long CPU hogs get demoted down (Q1 -> Q2 -> ...). Starvation is prevented using an Aging mechanism.',
    analogy:
      'Like an express checkout lane: everyone starts at the express counter (Q0). If you have only 2 items, you are done immediately! If you take too long, the cashier moves you to the standard cart line (Q1), and then the wholesale bulk line (Q2/Q3). If anyone waits too long in line, the manager boosts them back to express (Aging).',
    steps: [
      'Choose the number of queues (2 to 6) from the dropdown and select the algorithm for each queue.',
      'Rename processes and adjust arrival or burst times directly in the workload table.',
      'Click "Run Simulation" to generate the schedule.',
      'Use the Interactive Step Player to watch processes flow across queues as they exhaust their quanta, and watch Aging boost starved tasks back up.',
    ],
    glossary: [
      { term: 'MLFQ', plain: 'Multi-Level Feedback Queue — adaptive scheduling that learns process behavior on the fly' },
      { term: 'Queue Quanta', plain: 'Time slices allocated to processes in round robin queues' },
      { term: 'Demotion', plain: 'Moving a CPU-heavy process to a lower priority queue when it finishes its time slice' },
      { term: 'Aging (Starvation Prevention)', plain: 'Automatically promoting tasks that have waited a long time back to higher queues' },
    ],
  },
  scheduler: {
    title: 'How the CPU Decides Who Goes First (CPU Scheduler)',
    plainSummary:
      'You might have 50 programs open, but only a few CPU cores. The CPU Scheduler picks who gets a turn next. Different rules trade off between finishing quick tasks fast vs being fair to everyone.',
    analogy:
      'Imagine a grocery store with 1 cashier and 4 shoppers: FCFS serves whoever lined up first (even if they have 100 items); SJF serves the person with only 1 item first; Round Robin gives every shopper 2 minutes at the register and rotates.',
    steps: [
      'Pick a preset scenario (like "Convoy Effect" — 1 huge task blocking tiny tasks) and click "Simulate Algorithm".',
      'Look at the colorful Gantt Chart timeline bar showing exactly when each task runs.',
      'Click "Compare All 6" to immediately see which rule gives the lowest average Waiting Time, then use Play/Next on the Ready Queue Scrubber to watch millisecond by millisecond.',
    ],
    glossary: [
      { term: 'Arrival Time', plain: 'When the task enters the waiting line' },
      { term: 'Burst Time', plain: 'Total CPU seconds the task needs to finish' },
      { term: 'Time Quantum (RR)', plain: 'Max turn length before switching to the next task' },
      { term: 'Waiting Time (WT)', plain: 'How long a task sat waiting in line doing nothing (lower is better)' },
      { term: 'Turnaround Time (TAT)', plain: 'Total time from arriving in line to completely finishing' },
      { term: 'Response Time (RT)', plain: 'Wait before getting your very first tiny turn on the CPU' },
      { term: 'Preemptive', plain: 'A VIP or shorter urgent task can interrupt whoever is currently running' },
    ],
  },
  deadlocks: {
    title: 'Preventing & Spotting Computer Traffic Jams (Deadlock Monitor)',
    plainSummary:
      'A Deadlock happens when Program A refuses to let go of Resource 1 until it gets Resource 2, while Program B holds Resource 2 and refuses to move until it gets Resource 1. Both freeze forever.',
    analogy:
      'Four cars meet at a narrow 4-way intersection and each inches forward blocking the car to its right — nobody can move forward or turn!',
    steps: [
      'Start in "Banker\'s Avoidance" mode with the Safe Classic preset and press Play/Next to watch how the OS checks whether everyone can finish safely.',
      'Try "Unsafe Preset" or submit a greedy extra request to see why the Banker rejects risky requests before a freeze can happen.',
      'Switch to "Deadlock Detection & Graph" and load a Deadlock preset to see red cycle arrows highlight exactly which programs are stuck.',
    ],
    glossary: [
      { term: 'Allocation Matrix', plain: 'Resources each program is currently holding right now' },
      { term: 'Max Matrix', plain: 'Maximum total resources a program promises it could ever ask for' },
      { term: 'Available Vector', plain: 'Spare resources sitting free in the computer warehouse' },
      { term: 'Need Matrix', plain: 'Max minus Allocation — what each program still needs to finish' },
      { term: 'Safe Sequence', plain: 'A careful order of finishing tasks so nobody ever freezes' },
      { term: 'Wait-For Graph (WFG)', plain: 'A visual diagram where arrows in a closed circle mean a permanent freeze' },
    ],
  },
  memory: {
    title: 'Organizing the Computer Desk Space (Memory Manager)',
    plainSummary:
      'RAM is fast workspace memory. Programs need slots of RAM to run. This screen lets you test how the OS packs programs into RAM, translates pretend virtual addresses into physical chips, and swaps pages when RAM gets full.',
    analogy:
      'RAM is like a row of lockers in a gym: Contiguous allocation assigns a whole block of lockers side-by-side; Paging lets you slice your clothes into small bags and put each bag in any locker anywhere; Page replacement decides which old gym bag gets thrown into basement storage when all lockers are taken.',
    steps: [
      'In Contiguous mode, pick "First Fit", "Best Fit", or "Worst Fit" and click "Run Contiguous Allocation" to see where programs land.',
      'Click "Compact Holes" to see how the OS slides all programs together to create one big free space.',
      'Switch to "Paging & TLB" and click "Translate Address" to watch virtual pages look up fast in the TLB cache or do a 2-step page table walk.',
      'Switch to "Page Replacement" and compare FIFO, LRU, and Optimal to see which strategy causes the fewest slow page faults.',
    ],
    glossary: [
      { term: 'First Fit', plain: 'Puts the program in the very first locker that is big enough' },
      { term: 'Best Fit', plain: 'Searches for the smallest locker that barely fits to waste the least space' },
      { term: 'External Fragmentation', plain: 'Tons of free space scattered in tiny useless gaps' },
      { term: 'TLB', plain: 'Super-fast mini cheat sheet of recent virtual-to-physical translations' },
      { term: 'Page Fault', plain: 'Program asked for a page that was kicked to disk and must be reloaded slowly' },
      { term: 'Belady\'s Anomaly', plain: 'A strange quirk where giving FIFO more RAM lockers actually causes more faults!' },
    ],
  },
  disk: {
    title: 'How Hard Drive Arms Move to Read Data (Disk Scheduler)',
    plainSummary:
      'Mechanical hard drives have a moving metal arm reading tracks on a spinning platter. Moving the arm across tracks takes time (seek time). The Disk Scheduler orders requests so the arm travels the shortest total distance.',
    analogy:
      'Like an elevator in a 100-floor skyscraper: FCFS visits floors strictly in the order buttons were pressed (jumping all over); SSTF always stops at the nearest floor next; SCAN (Elevator) goes all the way up picking people up, then turns around and goes all the way down.',
    steps: [
      'Pick a preset scenario (like "Textbook Example" or "High Variation") and choose an algorithm (SSTF, SCAN, etc.).',
      'Click "Run Simulation" and observe the visual seek line showing the physical path the disk arm traveled.',
      'Click "Compare All 6" to see which algorithm required the fewest total head movements.',
    ],
    glossary: [
      { term: 'Cylinder', plain: 'A concentric track ring on the hard drive platter' },
      { term: 'Head Start', plain: 'Where the disk arm is sitting when new requests arrive' },
      { term: 'Seek Time', plain: 'Time taken to physically move the mechanical arm to a target track' },
      { term: 'SSTF', plain: 'Shortest Seek Time First — always jumps to the closest pending track next' },
      { term: 'SCAN (Elevator)', plain: 'Moves in one direction to the end, then sweeps back in the other' },
      { term: 'C-SCAN (Circular)', plain: 'Sweeps in one direction, then immediately jumps back to start without reading' },
    ],
  },
  history: {
    title: 'Permanent Task Logbook (Execution History)',
    plainSummary:
      'Every process, CPU schedule, and simulation you run in NexSys gets permanently logged here with timestamps, pass/fail status, and detailed step logs.',
    analogy:
      'Like an airplane flight data recorder (black box) that keeps an undeniable record of everything that happened.',
    steps: [
      'Use the filter buttons (All, Running, Completed, Failed) or type in the search bar to find a specific task.',
      'Click on any task row to expand its details and see exact start time, duration, and worker details.',
      'Click the red Cancel button on any active running task if you want to stop it early.',
    ],
    glossary: [
      { term: 'Workload ID', plain: 'Unique permanent identifier for a task run' },
      { term: 'Audit Trail', plain: 'Permanent log that cannot be altered or silently deleted' },
    ],
  },
  settings: {
    title: 'Appearance & System Preferences (Settings)',
    plainSummary:
      'Customize the NexSys visual theme (Dark Cyan, High Contrast, Emerald Terminal), toggle beginner-friendly explanations, and adjust how frequently live telemetry samples your PC.',
    analogy:
      'Like the dashboard settings in your car: switch between day and night mode, or change speedometer units.',
    steps: [
      'Pick your favorite theme (Dark Cyan, High Contrast, or Emerald Terminal) and watch the entire platform update instantly.',
      'Adjust the Telemetry Interval slider if you want faster or slower health samples.',
      'Toggle Beginner Mode on or off to show or hide the helpful guide cards at the top of each page.',
    ],
    glossary: [
      { term: 'Theme Preset', plain: 'Coordinated colors, borders, and background styles' },
      { term: 'Telemetry Interval', plain: 'How often the server checks CPU & RAM metrics' },
      { term: 'REST Fallback', plain: 'Backup communication if the real-time WebSocket connection drops' },
    ],
  },
};
