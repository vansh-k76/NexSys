#include <iostream>
#include <string>
#include "../include/engine_protocol.hpp"
#include "../include/process_manager.hpp"
#include "../include/scheduler.hpp"
#include "../include/thread_manager.hpp"
#include "../include/sync_primitives.hpp"

int main(int argc, char* argv[]) {
    // If run with --ping flag
    if (argc > 1 && std::string(argv[1]) == "--ping") {
        nexsys::json pong_data;
        pong_data["engine"] = "NexSys Native POSIX Execution Engine";
        pong_data["version"] = "1.3.0";
        pong_data["status"] = "ready";
        pong_data["protocol"] = "JSON-stdio-v1";
        pong_data["capabilities"] = nexsys::json::array({
            "FORK_EXEC", "IPC_PIPE", "ZOMBIE_ORPHAN", "INSPECT_PROC",
            "SCHEDULE_SIMULATE", "SCHEDULE_COMPARE",
            "THREAD_POOL", "RACE_CONDITION", "PRODUCER_CONSUMER",
            "READERS_WRITERS", "DINING_PHILOSOPHERS"
        });
        nexsys::emit_response("ping-0", "OK", pong_data);
        return 0;
    }

    std::cerr << "[NexSys Engine] Native execution engine started. Listening on stdin...\n";

    std::string line;
    while (std::getline(std::cin, line)) {
        if (line.empty()) continue;

        std::string req_id = "req-unknown";
        try {
            auto cmd = nexsys::json::parse(line);
            req_id = cmd.value("req_id", "req-unknown");
            std::string action = cmd.value("action", "");
            std::string workload_id = cmd.value("workload_id", "w-unknown");
            nexsys::json params = cmd.value("params", nexsys::json::object());

            if (action == "PING") {
                nexsys::json reply;
                reply["engine"] = "NexSys C++17 Engine";
                reply["status"] = "online";
                reply["timestamp_ms"] = 0;
                nexsys::emit_response(req_id, "SUCCESS", reply);
            } else if (action == "FORK_EXEC") {
                std::string program = params.value("program", "SLEEP_WORKER");
                int count = params.value("count", 1);
                int duration_ms = params.value("duration_ms", 1000);
                auto res = nexsys::ProcessManager::run_fork_exec(workload_id, program, count, duration_ms);
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "IPC_PIPE") {
                std::string payload = params.value("payload", "NexSys POSIX Pipe");
                std::string transform = params.value("transform", "UPPERCASE_CHECKSUM");
                auto res = nexsys::ProcessManager::run_ipc_pipe(workload_id, payload, transform);
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "ZOMBIE_ORPHAN") {
                std::string mode = params.value("mode", "BOTH");
                int hold_ms = params.value("hold_ms", 1200);
                auto res = nexsys::ProcessManager::run_zombie_orphan(workload_id, mode, hold_ms);
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "INSPECT_PROC") {
                int pid = params.value("pid", -1);
                auto info = nexsys::ProcessManager::inspect_proc_stat(pid);
                nexsys::json res = {
                    {"exists", info.exists},
                    {"pid", info.pid},
                    {"ppid", info.ppid},
                    {"state_char", std::string(1, info.state_char)},
                    {"state", info.state_name},
                    {"comm", info.comm},
                    {"cpu_time_ms", info.cpu_time_ms},
                    {"memory_rss_kb", info.memory_rss_kb}
                };
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "SCHEDULE_SIMULATE" || action == "SCHEDULE_COMPARE") {
                std::vector<nexsys::SchedProcessInput> procs;
                if (params.contains("processes") && params["processes"].is_array()) {
                    size_t idx = 0;
                    for (const auto& item : params["processes"]) {
                        nexsys::SchedProcessInput p;
                        p.id = item.value("id", "P" + std::to_string(idx + 1));
                        p.name = item.value("name", p.id);
                        p.arrival_time = item.value("arrivalTime", 0);
                        p.burst_time = item.value("burstTime", 1);
                        p.priority = item.value("priority", 1);
                        p.original_index = idx++;
                        procs.push_back(p);
                    }
                }
                int tq = params.value("timeQuantum", 2);
                if (action == "SCHEDULE_SIMULATE") {
                    std::string algo = params.value("algorithm", "FCFS");
                    auto result = nexsys::SchedulerEngine::simulate(algo, procs, tq);
                    nexsys::emit_response(req_id, "SUCCESS", nexsys::SchedulerEngine::result_to_json(result));
                } else {
                    nexsys::emit_response(req_id, "SUCCESS", nexsys::SchedulerEngine::compare_all(procs, tq));
                }
            } else if (action == "THREAD_POOL") {
                int num_threads = params.value("numThreads", 4);
                int work_units = params.value("workUnits", 120000);
                auto res = nexsys::ThreadManager::run_thread_pool(workload_id, num_threads, work_units);
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "RACE_CONDITION") {
                int num_threads = params.value("numThreads", 4);
                int iterations = params.value("iterationsPerThread", 5000);
                bool synchronized = params.value("synchronized", false);
                auto res = nexsys::ThreadManager::run_race_condition(workload_id, num_threads, iterations, synchronized);
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "PRODUCER_CONSUMER") {
                int buffer_size = params.value("bufferSize", 5);
                int producers = params.value("producers", 2);
                int consumers = params.value("consumers", 2);
                int items = params.value("itemsPerProducer", 4);
                int delay_ms = params.value("delayMs", 40);
                auto res = nexsys::SyncPrimitives::run_producer_consumer(
                    workload_id, buffer_size, producers, consumers, items, delay_ms
                );
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "READERS_WRITERS") {
                int readers = params.value("readers", 4);
                int writers = params.value("writers", 2);
                int iterations = params.value("iterations", 3);
                int delay_ms = params.value("delayMs", 40);
                auto res = nexsys::SyncPrimitives::run_readers_writers(
                    workload_id, readers, writers, iterations, delay_ms
                );
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "DINING_PHILOSOPHERS") {
                int philosophers = params.value("philosophers", 5);
                int rounds = params.value("rounds", 3);
                std::string strategy = params.value("strategy", "RESOURCE_HIERARCHY");
                int delay_ms = params.value("delayMs", 45);
                auto res = nexsys::SyncPrimitives::run_dining_philosophers(
                    workload_id, philosophers, rounds, strategy, delay_ms
                );
                nexsys::emit_response(req_id, "SUCCESS", res);
            } else if (action == "EXIT") {
                nexsys::json reply;
                reply["message"] = "Engine shutting down";
                nexsys::emit_response(req_id, "SUCCESS", reply);
                break;
            } else {
                nexsys::emit_error(req_id, "Unknown action: " + action);
            }
        } catch (const std::exception& ex) {
            nexsys::emit_error(req_id, std::string("Engine execution error: ") + ex.what());
        }
    }

    return 0;
}
