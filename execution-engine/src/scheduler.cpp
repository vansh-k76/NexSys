#include "../include/scheduler.hpp"

#include <algorithm>
#include <cmath>
#include <deque>
#include <limits>
#include <stdexcept>

namespace nexsys {

namespace {

void append_gantt(std::vector<GanttSegment>& gantt, const std::string& pid, const std::string& pname, int start, int end, bool is_idle) {
    if (start >= end) return;
    if (!gantt.empty() && gantt.back().is_idle == is_idle && gantt.back().process_id == pid && gantt.back().end == start) {
        gantt.back().end = end;
    } else {
        gantt.push_back({pid, pname, start, end, is_idle});
    }
}

double round2(double val) {
    return std::round(val * 100.0) / 100.0;
}

double round4(double val) {
    return std::round(val * 10000.0) / 10000.0;
}

void finalize_metrics(ScheduleResult& res, const std::vector<SchedProcessInput>& procs, const std::vector<int>& first_start, const std::vector<int>& completion) {
    const size_t n = procs.size();
    double sum_tat = 0.0;
    double sum_wt = 0.0;
    double sum_rt = 0.0;
    int total_burst = 0;

    res.processes.clear();
    res.processes.reserve(n);
    for (size_t i = 0; i < n; ++i) {
        int ct = completion[i];
        int tat = ct - procs[i].arrival_time;
        int wt = tat - procs[i].burst_time;
        int rt = first_start[i] - procs[i].arrival_time;

        ProcessMetrics pm;
        pm.id = procs[i].id;
        pm.name = procs[i].name;
        pm.arrival_time = procs[i].arrival_time;
        pm.burst_time = procs[i].burst_time;
        pm.priority = procs[i].priority;
        pm.start_time = first_start[i];
        pm.completion_time = ct;
        pm.turnaround_time = tat;
        pm.waiting_time = wt;
        pm.response_time = rt;
        res.processes.push_back(pm);

        sum_tat += tat;
        sum_wt += wt;
        sum_rt += rt;
        total_burst += procs[i].burst_time;
    }

    int min_at = procs[0].arrival_time;
    int max_ct = completion[0];
    for (size_t i = 0; i < n; ++i) {
        min_at = std::min(min_at, procs[i].arrival_time);
        max_ct = std::max(max_ct, completion[i]);
    }

    res.total_time = max_ct;
    int idle = 0;
    for (const auto& seg : res.gantt) {
        if (seg.is_idle) idle += (seg.end - seg.start);
    }
    res.idle_time = idle;

    int switches = 0;
    std::string prev_pid;
    for (const auto& seg : res.gantt) {
        if (seg.is_idle) continue;
        if (!prev_pid.empty() && prev_pid != seg.process_id) {
            switches++;
        }
        prev_pid = seg.process_id;
    }
    res.context_switches = switches;

    res.avg_turnaround_time = round2(sum_tat / static_cast<double>(n));
    res.avg_waiting_time = round2(sum_wt / static_cast<double>(n));
    res.avg_response_time = round2(sum_rt / static_cast<double>(n));
    res.cpu_utilization_percent = res.total_time > 0
        ? round2((static_cast<double>(total_burst) / static_cast<double>(res.total_time)) * 100.0)
        : 0.0;
    res.throughput = res.total_time > 0
        ? round4(static_cast<double>(n) / static_cast<double>(res.total_time))
        : 0.0;
}

} // namespace

ScheduleResult SchedulerEngine::simulate(
    const std::string& algorithm,
    const std::vector<SchedProcessInput>& input_processes,
    int time_quantum
) {
    if (input_processes.empty()) {
        throw std::invalid_argument("At least one process is required for scheduling");
    }
    if (algorithm == "RR" && time_quantum < 1) {
        throw std::invalid_argument("Round Robin time quantum must be >= 1");
    }

    std::vector<SchedProcessInput> procs = input_processes;
    for (size_t i = 0; i < procs.size(); ++i) {
        if (procs[i].name.empty()) procs[i].name = procs[i].id;
        procs[i].original_index = i;
    }

    const size_t n = procs.size();
    std::vector<int> remaining(n);
    std::vector<int> first_start(n, -1);
    std::vector<int> completion(n, 0);
    std::vector<bool> done(n, false);
    for (size_t i = 0; i < n; ++i) remaining[i] = procs[i].burst_time;

    ScheduleResult res;
    res.algorithm = algorithm;
    res.time_quantum = time_quantum;

    if (algorithm == "FCFS" || algorithm == "SJF" || algorithm == "PRIORITY_NP") {
        size_t completed = 0;
        int current_time = 0;

        while (completed < n) {
            std::vector<size_t> ready;
            for (size_t i = 0; i < n; ++i) {
                if (!done[i] && procs[i].arrival_time <= current_time) {
                    ready.push_back(i);
                }
            }

            if (ready.empty()) {
                int next_at = std::numeric_limits<int>::max();
                for (size_t i = 0; i < n; ++i) {
                    if (!done[i]) next_at = std::min(next_at, procs[i].arrival_time);
                }
                append_gantt(res.gantt, "IDLE", "IDLE", current_time, next_at, true);
                res.timeline.push_back({current_time, "CPU_IDLE", "IDLE", {}});
                current_time = next_at;
                continue;
            }

            auto cmp = [&](size_t a, size_t b) {
                if (algorithm == "FCFS") {
                    if (procs[a].arrival_time != procs[b].arrival_time)
                        return procs[a].arrival_time < procs[b].arrival_time;
                    return procs[a].original_index < procs[b].original_index;
                }
                if (algorithm == "SJF") {
                    if (procs[a].burst_time != procs[b].burst_time)
                        return procs[a].burst_time < procs[b].burst_time;
                    if (procs[a].arrival_time != procs[b].arrival_time)
                        return procs[a].arrival_time < procs[b].arrival_time;
                    return procs[a].original_index < procs[b].original_index;
                }
                // PRIORITY_NP (lower integer = higher priority)
                if (procs[a].priority != procs[b].priority)
                    return procs[a].priority < procs[b].priority;
                if (procs[a].arrival_time != procs[b].arrival_time)
                    return procs[a].arrival_time < procs[b].arrival_time;
                return procs[a].original_index < procs[b].original_index;
            };

            std::sort(ready.begin(), ready.end(), cmp);
            size_t chosen = ready.front();

            std::vector<std::string> rq_ids;
            for (size_t k = 1; k < ready.size(); ++k) rq_ids.push_back(procs[ready[k]].id);
            res.timeline.push_back({current_time, "DISPATCH", procs[chosen].id, rq_ids});

            first_start[chosen] = current_time;
            int end_time = current_time + procs[chosen].burst_time;
            append_gantt(res.gantt, procs[chosen].id, procs[chosen].name, current_time, end_time, false);
            completion[chosen] = end_time;
            done[chosen] = true;
            completed++;
            current_time = end_time;
        }
    } else if (algorithm == "SRTF" || algorithm == "PRIORITY_P") {
        size_t completed = 0;
        int current_time = 0;
        std::string last_running;

        while (completed < n) {
            std::vector<size_t> ready;
            for (size_t i = 0; i < n; ++i) {
                if (!done[i] && procs[i].arrival_time <= current_time) {
                    ready.push_back(i);
                }
            }

            if (ready.empty()) {
                int next_at = std::numeric_limits<int>::max();
                for (size_t i = 0; i < n; ++i) {
                    if (!done[i]) next_at = std::min(next_at, procs[i].arrival_time);
                }
                append_gantt(res.gantt, "IDLE", "IDLE", current_time, next_at, true);
                res.timeline.push_back({current_time, "CPU_IDLE", "IDLE", {}});
                last_running = "IDLE";
                current_time = next_at;
                continue;
            }

            auto cmp = [&](size_t a, size_t b) {
                if (algorithm == "SRTF") {
                    if (remaining[a] != remaining[b]) return remaining[a] < remaining[b];
                    if (procs[a].arrival_time != procs[b].arrival_time)
                        return procs[a].arrival_time < procs[b].arrival_time;
                    return procs[a].original_index < procs[b].original_index;
                }
                // PRIORITY_P
                if (procs[a].priority != procs[b].priority)
                    return procs[a].priority < procs[b].priority;
                if (procs[a].arrival_time != procs[b].arrival_time)
                    return procs[a].arrival_time < procs[b].arrival_time;
                return procs[a].original_index < procs[b].original_index;
            };

            std::sort(ready.begin(), ready.end(), cmp);
            size_t chosen = ready.front();

            if (first_start[chosen] == -1) {
                first_start[chosen] = current_time;
            }

            if (last_running != procs[chosen].id) {
                std::vector<std::string> rq_ids;
                for (size_t k = 1; k < ready.size(); ++k) rq_ids.push_back(procs[ready[k]].id);
                res.timeline.push_back({current_time, last_running.empty() ? "DISPATCH" : "PREEMPT_DISPATCH", procs[chosen].id, rq_ids});
                last_running = procs[chosen].id;
            }

            // Event-driven jump: run until either chosen completes or next future arrival occurs
            int next_arrival = std::numeric_limits<int>::max();
            for (size_t i = 0; i < n; ++i) {
                if (!done[i] && procs[i].arrival_time > current_time) {
                    next_arrival = std::min(next_arrival, procs[i].arrival_time);
                }
            }

            int run_for = remaining[chosen];
            if (next_arrival != std::numeric_limits<int>::max()) {
                run_for = std::min(run_for, next_arrival - current_time);
            }

            append_gantt(res.gantt, procs[chosen].id, procs[chosen].name, current_time, current_time + run_for, false);
            remaining[chosen] -= run_for;
            current_time += run_for;

            if (remaining[chosen] == 0) {
                completion[chosen] = current_time;
                done[chosen] = true;
                completed++;
            }
        }
    } else if (algorithm == "RR") {
        std::vector<size_t> order(n);
        for (size_t i = 0; i < n; ++i) order[i] = i;
        std::sort(order.begin(), order.end(), [&](size_t a, size_t b) {
            if (procs[a].arrival_time != procs[b].arrival_time)
                return procs[a].arrival_time < procs[b].arrival_time;
            return procs[a].original_index < procs[b].original_index;
        });

        std::deque<size_t> rq;
        std::vector<bool> in_queue(n, false);
        size_t next_arrival_idx = 0;
        size_t completed = 0;
        int current_time = 0;

        auto enqueue_arrivals = [&](int up_to_time) {
            while (next_arrival_idx < n && procs[order[next_arrival_idx]].arrival_time <= up_to_time) {
                size_t idx = order[next_arrival_idx++];
                if (!done[idx] && !in_queue[idx]) {
                    rq.push_back(idx);
                    in_queue[idx] = true;
                }
            }
        };

        enqueue_arrivals(current_time);

        while (completed < n) {
            if (rq.empty()) {
                int next_at = procs[order[next_arrival_idx]].arrival_time;
                append_gantt(res.gantt, "IDLE", "IDLE", current_time, next_at, true);
                res.timeline.push_back({current_time, "CPU_IDLE", "IDLE", {}});
                current_time = next_at;
                enqueue_arrivals(current_time);
                continue;
            }

            size_t chosen = rq.front();
            rq.pop_front();
            in_queue[chosen] = false;

            if (first_start[chosen] == -1) {
                first_start[chosen] = current_time;
            }

            std::vector<std::string> rq_ids;
            for (size_t idx : rq) rq_ids.push_back(procs[idx].id);
            res.timeline.push_back({current_time, "QUANTUM_DISPATCH", procs[chosen].id, rq_ids});

            int slice = std::min(time_quantum, remaining[chosen]);
            append_gantt(res.gantt, procs[chosen].id, procs[chosen].name, current_time, current_time + slice, false);
            remaining[chosen] -= slice;
            current_time += slice;

            // Newly arrived processes by current_time enter ready queue before re-queueing preempted process
            enqueue_arrivals(current_time);

            if (remaining[chosen] == 0) {
                completion[chosen] = current_time;
                done[chosen] = true;
                completed++;
            } else {
                rq.push_back(chosen);
                in_queue[chosen] = true;
            }
        }
    } else {
        throw std::invalid_argument("Unsupported scheduling algorithm: " + algorithm);
    }

    finalize_metrics(res, procs, first_start, completion);
    return res;
}

json SchedulerEngine::result_to_json(const ScheduleResult& result) {
    json gantt_arr = json::array();
    for (const auto& s : result.gantt) {
        gantt_arr.push_back({
            {"processId", s.process_id},
            {"processName", s.process_name},
            {"start", s.start},
            {"end", s.end},
            {"duration", s.end - s.start},
            {"isIdle", s.is_idle}
        });
    }

    json proc_arr = json::array();
    for (const auto& p : result.processes) {
        proc_arr.push_back({
            {"id", p.id},
            {"name", p.name},
            {"arrivalTime", p.arrival_time},
            {"burstTime", p.burst_time},
            {"priority", p.priority},
            {"startTime", p.start_time},
            {"completionTime", p.completion_time},
            {"turnaroundTime", p.turnaround_time},
            {"waitingTime", p.waiting_time},
            {"responseTime", p.response_time}
        });
    }

    json timeline_arr = json::array();
    for (const auto& t : result.timeline) {
        timeline_arr.push_back({
            {"time", t.time},
            {"event", t.event},
            {"runningProcessId", t.running_process_id},
            {"readyQueue", t.ready_queue}
        });
    }

    return {
        {"algorithm", result.algorithm},
        {"timeQuantum", result.algorithm == "RR" ? json(result.time_quantum) : json(nullptr)},
        {"isSimulated", true},
        {"label", "SIMULATED_ALGORITHM"},
        {"gantt", gantt_arr},
        {"processes", proc_arr},
        {"timeline", timeline_arr},
        {"metrics", {
            {"avgTurnaroundTime", result.avg_turnaround_time},
            {"avgWaitingTime", result.avg_waiting_time},
            {"avgResponseTime", result.avg_response_time},
            {"totalTime", result.total_time},
            {"idleTime", result.idle_time},
            {"contextSwitches", result.context_switches},
            {"cpuUtilizationPercent", result.cpu_utilization_percent},
            {"throughput", result.throughput}
        }}
    };
}

json SchedulerEngine::compare_all(const std::vector<SchedProcessInput>& input_processes, int time_quantum) {
    static const std::vector<std::string> algos = {"FCFS", "SJF", "SRTF", "RR", "PRIORITY_NP", "PRIORITY_P"};
    json results = json::array();
    for (const auto& algo : algos) {
        results.push_back(result_to_json(simulate(algo, input_processes, time_quantum)));
    }
    return {{"comparisons", results}, {"timeQuantum", time_quantum}};
}

json SchedulerEngine::simulate_mlfq(
    const std::vector<SchedProcessInput>& input_processes,
    const std::vector<int>& queue_quanta,
    int aging_threshold
) {
    if (input_processes.empty()) {
        throw std::invalid_argument("At least one process required for MLFQ scheduling");
    }

    struct MlfqProc {
        std::string id;
        std::string name;
        int arrival_time;
        int burst_time;
        int priority;
        int remaining_burst;
        int current_queue;
        int time_in_queue;
        int wait_in_queue;
        int first_start;
        int completion_time;
        int demotions;
        int promotions;
        size_t original_index;
    };

    const size_t n = input_processes.size();
    std::vector<MlfqProc> procs;
    procs.reserve(n);
    for (size_t i = 0; i < n; ++i) {
        procs.push_back({
            input_processes[i].id,
            input_processes[i].name.empty() ? input_processes[i].id : input_processes[i].name,
            input_processes[i].arrival_time,
            input_processes[i].burst_time,
            input_processes[i].priority,
            input_processes[i].burst_time,
            0, 0, 0, -1, 0, 0, 0, i
        });
    }

    std::vector<size_t> order(n);
    for (size_t i = 0; i < n; ++i) order[i] = i;
    std::sort(order.begin(), order.end(), [&](size_t a, size_t b) {
        if (procs[a].arrival_time != procs[b].arrival_time) return procs[a].arrival_time < procs[b].arrival_time;
        return procs[a].original_index < procs[b].original_index;
    });

    std::vector<std::deque<size_t>> queues(4);
    std::vector<GanttSegment> gantt;
    json events_log = json::array();

    int current_time = 0;
    size_t arrival_idx = 0;
    size_t completed = 0;

    auto enqueue_arrivals = [&](int t) {
        while (arrival_idx < n && procs[order[arrival_idx]].arrival_time <= t) {
            size_t p = order[arrival_idx++];
            procs[p].current_queue = 0;
            procs[p].time_in_queue = 0;
            procs[p].wait_in_queue = 0;
            queues[0].push_back(p);
            events_log.push_back({
                {"time", procs[p].arrival_time},
                {"type", "ARRIVAL"},
                {"processId", procs[p].id},
                {"message", "Process " + procs[p].name + " arrived -> enqueued into Q0"}
            });
        }
    };

    auto apply_aging = [&](int delta, size_t running_p) {
        for (int q = 1; q <= 3; ++q) {
            std::deque<size_t> next_q;
            while (!queues[q].empty()) {
                size_t p = queues[q].front();
                queues[q].pop_front();
                if (p == running_p) {
                    next_q.push_back(p);
                    continue;
                }
                procs[p].wait_in_queue += delta;
                if (procs[p].wait_in_queue >= aging_threshold) {
                    int promoted_q = std::max(0, q - 1);
                    procs[p].current_queue = promoted_q;
                    procs[p].time_in_queue = 0;
                    procs[p].wait_in_queue = 0;
                    procs[p].promotions++;
                    queues[promoted_q].push_back(p);
                    events_log.push_back({
                        {"time", current_time},
                        {"type", "AGING_PROMOTION"},
                        {"processId", procs[p].id},
                        {"message", "Starvation Prevention: " + procs[p].name + " promoted to Q" + std::to_string(promoted_q)}
                    });
                } else {
                    next_q.push_back(p);
                }
            }
            queues[q] = next_q;
        }
    };

    enqueue_arrivals(current_time);

    while (completed < n) {
        int selected_q = -1;
        for (int q = 0; q <= 3; ++q) {
            if (!queues[q].empty()) {
                selected_q = q;
                break;
            }
        }

        if (selected_q == -1) {
            int next_at = procs[order[arrival_idx]].arrival_time;
            append_gantt(gantt, "IDLE", "IDLE", current_time, next_at, true);
            current_time = next_at;
            enqueue_arrivals(current_time);
            continue;
        }

        size_t chosen = queues[selected_q].front();
        queues[selected_q].pop_front();

        if (procs[chosen].first_start == -1) {
            procs[chosen].first_start = current_time;
        }

        int q_quantum = (selected_q < (int)queue_quanta.size()) ? queue_quanta[selected_q] : (2 << selected_q);
        int quantum_remaining = q_quantum - procs[chosen].time_in_queue;

        int next_high_arrival = std::numeric_limits<int>::max();
        if (selected_q > 0) {
            for (size_t i = arrival_idx; i < n; ++i) {
                if (procs[order[i]].arrival_time > current_time) {
                    next_high_arrival = procs[order[i]].arrival_time;
                    break;
                }
            }
        }

        int run_duration = std::min(procs[chosen].remaining_burst, quantum_remaining);
        bool preempted = false;
        if (next_high_arrival != std::numeric_limits<int>::max() && next_high_arrival < current_time + run_duration) {
            run_duration = next_high_arrival - current_time;
            preempted = true;
        }

        append_gantt(gantt, procs[chosen].id, procs[chosen].name, current_time, current_time + run_duration, false);
        procs[chosen].remaining_burst -= run_duration;
        procs[chosen].time_in_queue += run_duration;
        current_time += run_duration;

        apply_aging(run_duration, chosen);
        enqueue_arrivals(current_time);

        if (procs[chosen].remaining_burst == 0) {
            procs[chosen].completion_time = current_time;
            completed++;
            events_log.push_back({
                {"time", current_time},
                {"type", "COMPLETION"},
                {"processId", procs[chosen].id},
                {"message", "Process " + procs[chosen].name + " completed execution"}
            });
        } else if (preempted) {
            queues[selected_q].push_front(chosen);
        } else if (procs[chosen].time_in_queue >= q_quantum) {
            procs[chosen].time_in_queue = 0;
            procs[chosen].wait_in_queue = 0;
            int next_q = std::min(3, selected_q + 1);
            procs[chosen].current_queue = next_q;
            if (next_q != selected_q) procs[chosen].demotions++;
            queues[next_q].push_back(chosen);
            events_log.push_back({
                {"time", current_time},
                {"type", "DEMOTION"},
                {"processId", procs[chosen].id},
                {"message", "Demoted " + procs[chosen].name + " to Q" + std::to_string(next_q)}
            });
        } else {
            queues[selected_q].push_back(chosen);
        }
    }

    double sum_tat = 0.0, sum_wt = 0.0, sum_rt = 0.0;
    int total_burst = 0, total_demotions = 0, total_promotions = 0;
    json proc_arr = json::array();

    for (const auto& p : procs) {
        int tat = p.completion_time - p.arrival_time;
        int wt = tat - p.burst_time;
        int rt = p.first_start - p.arrival_time;
        sum_tat += tat;
        sum_wt += wt;
        sum_rt += rt;
        total_burst += p.burst_time;
        total_demotions += p.demotions;
        total_promotions += p.promotions;

        proc_arr.push_back({
            {"id", p.id},
            {"name", p.name},
            {"arrivalTime", p.arrival_time},
            {"burstTime", p.burst_time},
            {"startTime", p.first_start},
            {"completionTime", p.completion_time},
            {"turnaroundTime", tat},
            {"waitingTime", wt},
            {"responseTime", rt},
            {"demotions", p.demotions},
            {"promotions", p.promotions},
            {"finalQueue", p.current_queue}
        });
    }

    json gantt_arr = json::array();
    for (const auto& seg : gantt) {
        gantt_arr.push_back({
            {"processId", seg.process_id},
            {"processName", seg.process_name},
            {"start", seg.start},
            {"end", seg.end},
            {"duration", seg.end - seg.start},
            {"isIdle", seg.is_idle}
        });
    }

    int idle_time = 0;
    for (const auto& s : gantt) if (s.is_idle) idle_time += (s.end - s.start);

    return {
        {"algorithm", "MLFQ"},
        {"queueQuanta", queueQuanta},
        {"agingThreshold", aging_threshold},
        {"isSimulated", true},
        {"gantt", gantt_arr},
        {"processes", proc_arr},
        {"eventsLog", events_log},
        {"metrics", {
            {"avgTurnaroundTime", round2(sum_tat / n)},
            {"avgWaitingTime", round2(sum_wt / n)},
            {"avgResponseTime", round2(sum_rt / n)},
            {"totalTime", current_time},
            {"idleTime", idle_time},
            {"totalDemotions", total_demotions},
            {"totalPromotions", total_promotions},
            {"cpuUtilizationPercent", current_time > 0 ? round2((total_burst * 100.0) / current_time) : 0.0},
            {"throughput", current_time > 0 ? round4((double)n / current_time) : 0.0}
        }}
    };
}

} // namespace nexsys

