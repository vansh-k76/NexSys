#include "../include/scheduler.hpp"

#include <cassert>
#include <cmath>
#include <iostream>
#include <stdexcept>
#include <vector>

using namespace nexsys;

int main() {
    // 1. Textbook FCFS, SJF, SRTF, RR(q=2), PRIORITY_NP, PRIORITY_P verification
    std::vector<SchedProcessInput> procs = {
        {"P1", "P1", 0, 5, 2, 0},
        {"P2", "P2", 1, 3, 1, 1},
        {"P3", "P3", 2, 8, 4, 2},
        {"P4", "P4", 3, 6, 3, 3},
    };

    auto fcfs = SchedulerEngine::simulate("FCFS", procs, 2);
    assert(fcfs.algorithm == "FCFS");
    assert(fcfs.total_time == 22);
    assert(std::abs(fcfs.avg_waiting_time - 5.75) < 0.05);

    auto sjf = SchedulerEngine::simulate("SJF", procs, 2);
    assert(sjf.algorithm == "SJF");
    assert(sjf.total_time == 22);
    assert(sjf.avg_waiting_time <= fcfs.avg_waiting_time);

    auto srtf = SchedulerEngine::simulate("SRTF", procs, 2);
    assert(srtf.algorithm == "SRTF");
    assert(srtf.total_time == 22);

    auto rr = SchedulerEngine::simulate("RR", procs, 2);
    assert(rr.algorithm == "RR");
    assert(rr.total_time == 22);

    auto prio_np = SchedulerEngine::simulate("PRIORITY_NP", procs, 2);
    assert(prio_np.algorithm == "PRIORITY_NP");
    assert(prio_np.total_time == 22);

    auto prio_p = SchedulerEngine::simulate("PRIORITY_P", procs, 2);
    assert(prio_p.algorithm == "PRIORITY_P");
    assert(prio_p.total_time == 22);

    // 2. Idle gap accounting
    std::vector<SchedProcessInput> gap_procs = {
        {"P1", "LateJob", 4, 3, 1, 0},
    };
    auto gap_res = SchedulerEngine::simulate("FCFS", gap_procs, 2);
    assert(gap_res.idle_time == 4);
    assert(gap_res.total_time == 7);

    // 3. Invalid parameter guards (empty queue)
    bool threw_empty = false;
    try {
        SchedulerEngine::simulate("FCFS", {}, 2);
    } catch (const std::invalid_argument&) {
        threw_empty = true;
    }
    assert(threw_empty);

    std::cout << "[C++ Unit Tests] All SchedulerEngine C++17 assertions passed (0 errors).\n";
    return 0;
}

