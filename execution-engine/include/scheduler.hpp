#pragma once

#include <string>
#include <vector>
#include "engine_protocol.hpp"

namespace nexsys {

struct SchedProcessInput {
    std::string id;
    std::string name;
    int arrival_time = 0;
    int burst_time = 1;
    int priority = 1;
    size_t original_index = 0;
};

struct GanttSegment {
    std::string process_id;
    std::string process_name;
    int start = 0;
    int end = 0;
    bool is_idle = false;
};

struct ReadyQueueSnapshot {
    int time = 0;
    std::string event;
    std::string running_process_id;
    std::vector<std::string> ready_queue;
};

struct ProcessMetrics {
    std::string id;
    std::string name;
    int arrival_time = 0;
    int burst_time = 0;
    int priority = 1;
    int start_time = -1;
    int completion_time = 0;
    int turnaround_time = 0;
    int waiting_time = 0;
    int response_time = 0;
};

struct ScheduleResult {
    std::string algorithm;
    int time_quantum = 2;
    std::vector<GanttSegment> gantt;
    std::vector<ProcessMetrics> processes;
    std::vector<ReadyQueueSnapshot> timeline;
    double avg_turnaround_time = 0.0;
    double avg_waiting_time = 0.0;
    double avg_response_time = 0.0;
    int total_time = 0;
    int idle_time = 0;
    int context_switches = 0;
    double cpu_utilization_percent = 0.0;
    double throughput = 0.0;
};

class SchedulerEngine {
public:
    static ScheduleResult simulate(
        const std::string& algorithm,
        const std::vector<SchedProcessInput>& input_processes,
        int time_quantum = 2
    );

    static json result_to_json(const ScheduleResult& result);
    static json compare_all(const std::vector<SchedProcessInput>& input_processes, int time_quantum = 2);
    static json simulate_mlfq(
        const std::vector<SchedProcessInput>& input_processes,
        const std::vector<int>& queue_quanta = {2, 4, 8, 16},
        int aging_threshold = 20
    );
};

} // namespace nexsys

