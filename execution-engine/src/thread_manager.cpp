#include "../include/thread_manager.hpp"

#include <cstdint>
#include <sstream>
#include <stdexcept>
#include <vector>

#ifdef _WIN32

namespace nexsys {

json ThreadManager::run_thread_pool(const std::string&, int, int) {
    throw std::runtime_error("POSIX pthread worker pool requires Linux/WSL2 execution environment");
}

json ThreadManager::run_race_condition(const std::string&, int, int, bool) {
    throw std::runtime_error("POSIX pthread race condition sandbox requires Linux/WSL2 execution environment");
}

} // namespace nexsys

#else

#include <sched.h>
#include <time.h>

namespace nexsys {

namespace {

long long monotonic_us() {
    struct timespec ts {};
    ::clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<long long>(ts.tv_sec) * 1000000LL + static_cast<long long>(ts.tv_nsec) / 1000LL;
}

std::string pthread_id_str(pthread_t tid) {
    std::ostringstream oss;
    oss << "0x" << std::hex << static_cast<unsigned long>(tid);
    return oss.str();
}

long long count_primes_range(int start, int end) {
    long long count = 0;
    for (int n = std::max(2, start); n <= end; ++n) {
        bool prime = true;
        for (int d = 2; d * d <= n; ++d) {
            if (n % d == 0) {
                prime = false;
                break;
            }
        }
        if (prime) ++count;
    }
    return count;
}

struct PoolTaskArg {
    std::string workload_id;
    int task_index;
    int range_start;
    int range_end;
    pthread_mutex_t* emit_mutex;
    long long prime_count = 0;
    long long duration_us = 0;
    std::string tid_str;
};

void* pool_worker_fn(void* raw) {
    auto* arg = static_cast<PoolTaskArg*>(raw);
    arg->tid_str = pthread_id_str(::pthread_self());

    {
        MutexGuard g(arg->emit_mutex);
        emit_event("THREAD_STARTED", arg->workload_id, {
            {"thread_id", arg->tid_str},
            {"task_index", arg->task_index},
            {"range_start", arg->range_start},
            {"range_end", arg->range_end}
        });
    }

    long long t0 = monotonic_us();
    arg->prime_count = count_primes_range(arg->range_start, arg->range_end);
    arg->duration_us = monotonic_us() - t0;

    {
        MutexGuard g(arg->emit_mutex);
        emit_event("THREAD_JOINED", arg->workload_id, {
            {"thread_id", arg->tid_str},
            {"task_index", arg->task_index},
            {"primes_found", arg->prime_count},
            {"duration_ms", std::max(1LL, arg->duration_us / 1000LL)}
        });
    }
    return nullptr;
}

struct RaceArg {
    std::string workload_id;
    int task_index;
    int iterations;
    bool synchronized;
    volatile long long* shared_counter;
    pthread_mutex_t* counter_mutex;
    pthread_mutex_t* emit_mutex;
    long long duration_us = 0;
    std::string tid_str;
};

void* race_worker_fn(void* raw) {
    auto* arg = static_cast<RaceArg*>(raw);
    arg->tid_str = pthread_id_str(::pthread_self());

    {
        MutexGuard g(arg->emit_mutex);
        emit_event("THREAD_STARTED", arg->workload_id, {
            {"thread_id", arg->tid_str},
            {"task_index", arg->task_index},
            {"synchronized", arg->synchronized}
        });
    }

    long long t0 = monotonic_us();
    if (arg->synchronized) {
        {
            MutexGuard g(arg->emit_mutex);
            emit_event("LOCK_ACQUIRED", arg->workload_id, {
                {"thread_id", arg->tid_str},
                {"resource", "shared_counter_mutex"}
            });
        }
        for (int i = 0; i < arg->iterations; ++i) {
            ::pthread_mutex_lock(arg->counter_mutex);
            long long tmp = *arg->shared_counter;
            *arg->shared_counter = tmp + 1;
            ::pthread_mutex_unlock(arg->counter_mutex);
        }
        {
            MutexGuard g(arg->emit_mutex);
            emit_event("LOCK_RELEASED", arg->workload_id, {
                {"thread_id", arg->tid_str},
                {"resource", "shared_counter_mutex"}
            });
        }
    } else {
        for (int i = 0; i < arg->iterations; ++i) {
            long long tmp = *arg->shared_counter;
            // Brief non-atomic read-modify-write gap to expose real race interleaving
            if ((i & 0x3F) == 0) ::sched_yield();
            *arg->shared_counter = tmp + 1;
        }
    }
    arg->duration_us = monotonic_us() - t0;

    {
        MutexGuard g(arg->emit_mutex);
        emit_event("THREAD_JOINED", arg->workload_id, {
            {"thread_id", arg->tid_str},
            {"task_index", arg->task_index},
            {"duration_ms", std::max(1LL, arg->duration_us / 1000LL)}
        });
    }
    return nullptr;
}

} // namespace

json ThreadManager::run_thread_pool(const std::string& workload_id, int num_threads, int work_units) {
    if (num_threads < 1 || num_threads > MAX_THREADS) {
        throw std::invalid_argument("num_threads must be between 1 and 16");
    }
    if (work_units < 10000 || work_units > 500000) {
        throw std::invalid_argument("work_units must be between 10000 and 500000");
    }

    // Sequential baseline timing
    long long seq_t0 = monotonic_us();
    long long seq_primes = count_primes_range(2, work_units);
    long long seq_us = std::max(1LL, monotonic_us() - seq_t0);

    pthread_mutex_t emit_mutex;
    ::pthread_mutex_init(&emit_mutex, nullptr);

    std::vector<pthread_t> tids(static_cast<size_t>(num_threads));
    std::vector<PoolTaskArg> args(static_cast<size_t>(num_threads));

    int chunk = work_units / num_threads;
    long long par_t0 = monotonic_us();

    for (int i = 0; i < num_threads; ++i) {
        int start = (i == 0) ? 2 : (i * chunk + 1);
        int end = (i == num_threads - 1) ? work_units : ((i + 1) * chunk);
        args[i] = {workload_id, i, start, end, &emit_mutex, 0, 0, ""};
        ::pthread_create(&tids[i], nullptr, pool_worker_fn, &args[i]);
    }

    long long total_primes = 0;
    json thread_rows = json::array();
    for (int i = 0; i < num_threads; ++i) {
        ::pthread_join(tids[i], nullptr);
        total_primes += args[i].prime_count;
        thread_rows.push_back({
            {"pthreadId", args[i].tid_str},
            {"taskIndex", args[i].task_index},
            {"rangeStart", args[i].range_start},
            {"rangeEnd", args[i].range_end},
            {"primesFound", args[i].prime_count},
            {"durationMs", std::max(1LL, args[i].duration_us / 1000LL)}
        });
    }
    long long par_us = std::max(1LL, monotonic_us() - par_t0);
    ::pthread_mutex_destroy(&emit_mutex);

    double speedup = static_cast<double>(seq_us) / static_cast<double>(par_us);

    return {
        {"workloadId", workload_id},
        {"executionMode", "REAL_PTHREAD_ENGINE"},
        {"numThreads", num_threads},
        {"workUnits", work_units},
        {"sequentialPrimes", seq_primes},
        {"parallelPrimes", total_primes},
        {"sequentialMs", std::max(1LL, seq_us / 1000LL)},
        {"parallelMs", std::max(1LL, par_us / 1000LL)},
        {"speedupFactor", std::round(speedup * 100.0) / 100.0},
        {"threads", thread_rows}
    };
}

json ThreadManager::run_race_condition(
    const std::string& workload_id,
    int num_threads,
    int iterations_per_thread,
    bool synchronized
) {
    if (num_threads < 2 || num_threads > MAX_THREADS) {
        throw std::invalid_argument("num_threads must be between 2 and 16");
    }
    if (iterations_per_thread < 100 || iterations_per_thread > MAX_ITERATIONS_PER_THREAD) {
        throw std::invalid_argument("iterations_per_thread must be between 100 and 100000");
    }

    volatile long long shared_counter = 0;
    pthread_mutex_t counter_mutex;
    pthread_mutex_t emit_mutex;
    ::pthread_mutex_init(&counter_mutex, nullptr);
    ::pthread_mutex_init(&emit_mutex, nullptr);

    std::vector<pthread_t> tids(static_cast<size_t>(num_threads));
    std::vector<RaceArg> args(static_cast<size_t>(num_threads));

    long long t0 = monotonic_us();
    for (int i = 0; i < num_threads; ++i) {
        args[i] = {workload_id, i, iterations_per_thread, synchronized, &shared_counter, &counter_mutex, &emit_mutex, 0, ""};
        ::pthread_create(&tids[i], nullptr, race_worker_fn, &args[i]);
    }

    json thread_rows = json::array();
    for (int i = 0; i < num_threads; ++i) {
        ::pthread_join(tids[i], nullptr);
        thread_rows.push_back({
            {"pthreadId", args[i].tid_str},
            {"taskIndex", args[i].task_index},
            {"durationMs", std::max(1LL, args[i].duration_us / 1000LL)}
        });
    }
    long long elapsed_ms = std::max(1LL, (monotonic_us() - t0) / 1000LL);

    ::pthread_mutex_destroy(&counter_mutex);
    ::pthread_mutex_destroy(&emit_mutex);

    long long expected = static_cast<long long>(num_threads) * static_cast<long long>(iterations_per_thread);
    long long actual = shared_counter;
    long long missed = expected - actual;

    return {
        {"workloadId", workload_id},
        {"executionMode", "REAL_PTHREAD_ENGINE"},
        {"synchronized", synchronized},
        {"numThreads", num_threads},
        {"iterationsPerThread", iterations_per_thread},
        {"expectedCount", expected},
        {"actualCount", actual},
        {"missedUpdates", missed},
        {"raceDetected", missed != 0},
        {"durationMs", elapsed_ms},
        {"threads", thread_rows}
    };
}

} // namespace nexsys

#endif

