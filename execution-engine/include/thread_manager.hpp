#pragma once

#include <string>
#include "engine_protocol.hpp"

#ifndef _WIN32
#include <pthread.h>
#endif

namespace nexsys {

#ifndef _WIN32
class MutexGuard {
public:
    explicit MutexGuard(pthread_mutex_t* mtx) : mtx_(mtx) {
        ::pthread_mutex_lock(mtx_);
    }
    ~MutexGuard() {
        if (mtx_) ::pthread_mutex_unlock(mtx_);
    }
    MutexGuard(const MutexGuard&) = delete;
    MutexGuard& operator=(const MutexGuard&) = delete;
private:
    pthread_mutex_t* mtx_;
};
#endif

class ThreadManager {
public:
    static constexpr int MAX_THREADS = 16;
    static constexpr int MAX_ITERATIONS_PER_THREAD = 100000;

    static json run_thread_pool(
        const std::string& workload_id,
        int num_threads,
        int work_units
    );

    static json run_race_condition(
        const std::string& workload_id,
        int num_threads,
        int iterations_per_thread,
        bool synchronized
    );
};

} // namespace nexsys

