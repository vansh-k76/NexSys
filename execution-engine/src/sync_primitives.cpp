#include "../include/sync_primitives.hpp"
#include "../include/thread_manager.hpp"

#include <algorithm>
#include <sstream>
#include <stdexcept>
#include <vector>

#ifdef _WIN32

namespace nexsys {

json SyncPrimitives::run_producer_consumer(const std::string&, int, int, int, int, int) {
    throw std::runtime_error("POSIX sem_t Producer-Consumer requires Linux/WSL2 execution environment");
}

json SyncPrimitives::run_readers_writers(const std::string&, int, int, int, int) {
    throw std::runtime_error("POSIX pthread_rwlock_t Readers-Writers requires Linux/WSL2 execution environment");
}

json SyncPrimitives::run_dining_philosophers(const std::string&, int, int, const std::string&, int) {
    throw std::runtime_error("POSIX Dining Philosophers requires Linux/WSL2 execution environment");
}

} // namespace nexsys

#else

#include <errno.h>
#include <pthread.h>
#include <semaphore.h>
#include <time.h>

namespace nexsys {

namespace {

void sleep_ms_sync(int ms) {
    if (ms <= 0) return;
    struct timespec req {};
    req.tv_sec = ms / 1000;
    req.tv_nsec = static_cast<long>(ms % 1000) * 1000000L;
    while (::nanosleep(&req, &req) == -1 && errno == EINTR) {}
}

std::string tid_hex() {
    std::ostringstream oss;
    oss << "0x" << std::hex << static_cast<unsigned long>(::pthread_self());
    return oss.str();
}

long long now_ms() {
    struct timespec ts {};
    ::clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<long long>(ts.tv_sec) * 1000LL + static_cast<long long>(ts.tv_nsec) / 1000000LL;
}

struct BoundedBufferState {
    std::vector<int> slots;
    int capacity = 5;
    int head = 0;
    int tail = 0;
    int count = 0;
    int produced_total = 0;
    int consumed_total = 0;
    int total_items_target = 0;
    sem_t empty_slots;
    sem_t full_slots;
    pthread_mutex_t mutex;
    pthread_mutex_t emit_mutex;
};

struct PcWorkerArg {
    std::string workload_id;
    int index;
    int items;
    int delay_ms;
    BoundedBufferState* state;
};

json snapshot_buffer(const BoundedBufferState& st) {
    json arr = json::array();
    for (int v : st.slots) arr.push_back(v);
    return arr;
}

void* producer_fn(void* raw) {
    auto* arg = static_cast<PcWorkerArg*>(raw);
    auto* st = arg->state;
    std::string tid = tid_hex();

    {
        MutexGuard g(&st->emit_mutex);
        emit_event("THREAD_STARTED", arg->workload_id, {
            {"thread_id", tid}, {"role", "PRODUCER"}, {"task_index", arg->index}
        });
    }

    for (int i = 0; i < arg->items; ++i) {
        {
            MutexGuard g(&st->emit_mutex);
            emit_event("WAITING_SEMAPHORE", arg->workload_id, {
                {"thread_id", tid}, {"resource", "sem_empty_slots"}
            });
        }
        ::sem_wait(&st->empty_slots);

        ::pthread_mutex_lock(&st->mutex);
        int item_val = (arg->index + 1) * 100 + (i + 1);
        st->slots[st->tail] = item_val;
        st->tail = (st->tail + 1) % st->capacity;
        st->count++;
        st->produced_total++;
        json buf_snap = snapshot_buffer(*st);
        int cur_count = st->count;
        ::pthread_mutex_unlock(&st->mutex);

        {
            MutexGuard g(&st->emit_mutex);
            emit_event("BUFFER_PRODUCED", arg->workload_id, {
                {"thread_id", tid},
                {"resource", "bounded_buffer"},
                {"item", item_val},
                {"buffer", buf_snap},
                {"count", cur_count},
                {"capacity", st->capacity}
            });
        }

        ::sem_post(&st->full_slots);
        sleep_ms_sync(arg->delay_ms);
    }

    {
        MutexGuard g(&st->emit_mutex);
        emit_event("THREAD_JOINED", arg->workload_id, {
            {"thread_id", tid}, {"role", "PRODUCER"}, {"task_index", arg->index}
        });
    }
    return nullptr;
}

void* consumer_fn(void* raw) {
    auto* arg = static_cast<PcWorkerArg*>(raw);
    auto* st = arg->state;
    std::string tid = tid_hex();

    {
        MutexGuard g(&st->emit_mutex);
        emit_event("THREAD_STARTED", arg->workload_id, {
            {"thread_id", tid}, {"role", "CONSUMER"}, {"task_index", arg->index}
        });
    }

    for (int i = 0; i < arg->items; ++i) {
        {
            MutexGuard g(&st->emit_mutex);
            emit_event("WAITING_SEMAPHORE", arg->workload_id, {
                {"thread_id", tid}, {"resource", "sem_full_slots"}
            });
        }
        ::sem_wait(&st->full_slots);

        ::pthread_mutex_lock(&st->mutex);
        int item_val = st->slots[st->head];
        st->slots[st->head] = 0;
        st->head = (st->head + 1) % st->capacity;
        st->count--;
        st->consumed_total++;
        json buf_snap = snapshot_buffer(*st);
        int cur_count = st->count;
        ::pthread_mutex_unlock(&st->mutex);

        {
            MutexGuard g(&st->emit_mutex);
            emit_event("BUFFER_CONSUMED", arg->workload_id, {
                {"thread_id", tid},
                {"resource", "bounded_buffer"},
                {"item", item_val},
                {"buffer", buf_snap},
                {"count", cur_count},
                {"capacity", st->capacity}
            });
        }

        ::sem_post(&st->empty_slots);
        sleep_ms_sync(arg->delay_ms);
    }

    {
        MutexGuard g(&st->emit_mutex);
        emit_event("THREAD_JOINED", arg->workload_id, {
            {"thread_id", tid}, {"role", "CONSUMER"}, {"task_index", arg->index}
        });
    }
    return nullptr;
}

struct RwSharedState {
    int shared_value = 0;
    pthread_rwlock_t rwlock;
    pthread_mutex_t emit_mutex;
};

struct RwArg {
    std::string workload_id;
    int index;
    int iterations;
    int delay_ms;
    bool is_writer;
    RwSharedState* state;
};

void* rw_worker_fn(void* raw) {
    auto* arg = static_cast<RwArg*>(raw);
    std::string tid = tid_hex();
    {
        MutexGuard g(&arg->state->emit_mutex);
        emit_event("THREAD_STARTED", arg->workload_id, {
            {"thread_id", tid},
            {"role", arg->is_writer ? "WRITER" : "READER"},
            {"task_index", arg->index}
        });
    }

    for (int i = 0; i < arg->iterations; ++i) {
        if (arg->is_writer) {
            ::pthread_rwlock_wrlock(&arg->state->rwlock);
            arg->state->shared_value++;
            int val = arg->state->shared_value;
            {
                MutexGuard g(&arg->state->emit_mutex);
                emit_event("LOCK_ACQUIRED", arg->workload_id, {
                    {"thread_id", tid}, {"resource", "rwlock_write"}, {"value", val}
                });
            }
            sleep_ms_sync(arg->delay_ms);
            ::pthread_rwlock_unlock(&arg->state->rwlock);
            {
                MutexGuard g(&arg->state->emit_mutex);
                emit_event("LOCK_RELEASED", arg->workload_id, {
                    {"thread_id", tid}, {"resource", "rwlock_write"}
                });
            }
        } else {
            ::pthread_rwlock_rdlock(&arg->state->rwlock);
            int val = arg->state->shared_value;
            {
                MutexGuard g(&arg->state->emit_mutex);
                emit_event("LOCK_ACQUIRED", arg->workload_id, {
                    {"thread_id", tid}, {"resource", "rwlock_read"}, {"value", val}
                });
            }
            sleep_ms_sync(arg->delay_ms);
            ::pthread_rwlock_unlock(&arg->state->rwlock);
            {
                MutexGuard g(&arg->state->emit_mutex);
                emit_event("LOCK_RELEASED", arg->workload_id, {
                    {"thread_id", tid}, {"resource", "rwlock_read"}
                });
            }
        }
    }

    {
        MutexGuard g(&arg->state->emit_mutex);
        emit_event("THREAD_JOINED", arg->workload_id, {
            {"thread_id", tid},
            {"role", arg->is_writer ? "WRITER" : "READER"},
            {"task_index", arg->index}
        });
    }
    return nullptr;
}

struct PhilTableState {
    int n = 5;
    std::vector<pthread_mutex_t> forks;
    pthread_mutex_t emit_mutex;
};

struct PhilArg {
    std::string workload_id;
    int id;
    int rounds;
    int delay_ms;
    std::string strategy;
    PhilTableState* table;
    int meals_eaten = 0;
};

void* philosopher_fn(void* raw) {
    auto* arg = static_cast<PhilArg*>(raw);
    auto* tbl = arg->table;
    std::string tid = tid_hex();
    int left = arg->id;
    int right = (arg->id + 1) % tbl->n;

    int first = left;
    int second = right;
    if (arg->strategy == "RESOURCE_HIERARCHY") {
        first = std::min(left, right);
        second = std::max(left, right);
    } else if (arg->id % 2 == 1) {
        first = right;
        second = left;
    }

    {
        MutexGuard g(&tbl->emit_mutex);
        emit_event("THREAD_STARTED", arg->workload_id, {
            {"thread_id", tid}, {"philosopher", arg->id}
        });
    }

    for (int r = 0; r < arg->rounds; ++r) {
        {
            MutexGuard g(&tbl->emit_mutex);
            emit_event("PHILOSOPHER_THINKING", arg->workload_id, {
                {"thread_id", tid}, {"philosopher", arg->id}, {"round", r + 1}
            });
        }
        sleep_ms_sync(arg->delay_ms / 2);

        ::pthread_mutex_lock(&tbl->forks[first]);
        {
            MutexGuard g(&tbl->emit_mutex);
            emit_event("LOCK_ACQUIRED", arg->workload_id, {
                {"thread_id", tid}, {"philosopher", arg->id}, {"resource", "fork_" + std::to_string(first)}
            });
        }

        ::pthread_mutex_lock(&tbl->forks[second]);
        {
            MutexGuard g(&tbl->emit_mutex);
            emit_event("LOCK_ACQUIRED", arg->workload_id, {
                {"thread_id", tid}, {"philosopher", arg->id}, {"resource", "fork_" + std::to_string(second)}
            });
            emit_event("PHILOSOPHER_EATING", arg->workload_id, {
                {"thread_id", tid}, {"philosopher", arg->id}, {"round", r + 1}
            });
        }

        arg->meals_eaten++;
        sleep_ms_sync(arg->delay_ms);

        ::pthread_mutex_unlock(&tbl->forks[second]);
        ::pthread_mutex_unlock(&tbl->forks[first]);
        {
            MutexGuard g(&tbl->emit_mutex);
            emit_event("LOCK_RELEASED", arg->workload_id, {
                {"thread_id", tid},
                {"philosopher", arg->id},
                {"resource", "forks_" + std::to_string(first) + "_" + std::to_string(second)}
            });
        }
    }

    {
        MutexGuard g(&tbl->emit_mutex);
        emit_event("THREAD_JOINED", arg->workload_id, {
            {"thread_id", tid}, {"philosopher", arg->id}, {"meals_eaten", arg->meals_eaten}
        });
    }
    return nullptr;
}

} // namespace

json SyncPrimitives::run_producer_consumer(
    const std::string& workload_id,
    int buffer_size,
    int producers,
    int consumers,
    int items_per_producer,
    int delay_ms
) {
    BoundedBufferState st;
    st.capacity = buffer_size;
    st.slots.assign(static_cast<size_t>(buffer_size), 0);
    st.total_items_target = producers * items_per_producer;

    ::sem_init(&st.empty_slots, 0, static_cast<unsigned int>(buffer_size));
    ::sem_init(&st.full_slots, 0, 0);
    ::pthread_mutex_init(&st.mutex, nullptr);
    ::pthread_mutex_init(&st.emit_mutex, nullptr);

    std::vector<pthread_t> p_tids(static_cast<size_t>(producers));
    std::vector<pthread_t> c_tids(static_cast<size_t>(consumers));
    std::vector<PcWorkerArg> p_args(static_cast<size_t>(producers));
    std::vector<PcWorkerArg> c_args(static_cast<size_t>(consumers));

    long long t0 = now_ms();
    int base_consume = st.total_items_target / consumers;
    int extra_consume = st.total_items_target % consumers;

    for (int i = 0; i < producers; ++i) {
        p_args[i] = {workload_id, i, items_per_producer, delay_ms, &st};
        ::pthread_create(&p_tids[i], nullptr, producer_fn, &p_args[i]);
    }
    for (int i = 0; i < consumers; ++i) {
        int c_items = base_consume + (i < extra_consume ? 1 : 0);
        c_args[i] = {workload_id, i, c_items, delay_ms, &st};
        ::pthread_create(&c_tids[i], nullptr, consumer_fn, &c_args[i]);
    }

    for (int i = 0; i < producers; ++i) ::pthread_join(p_tids[i], nullptr);
    for (int i = 0; i < consumers; ++i) ::pthread_join(c_tids[i], nullptr);

    long long duration_ms = std::max(1LL, now_ms() - t0);
    ::sem_destroy(&st.empty_slots);
    ::sem_destroy(&st.full_slots);
    ::pthread_mutex_destroy(&st.mutex);
    ::pthread_mutex_destroy(&st.emit_mutex);

    return {
        {"workloadId", workload_id},
        {"executionMode", "REAL_PTHREAD_ENGINE"},
        {"bufferSize", buffer_size},
        {"producers", producers},
        {"consumers", consumers},
        {"producedTotal", st.produced_total},
        {"consumedTotal", st.consumed_total},
        {"finalBufferCount", st.count},
        {"integrityVerified", st.produced_total == st.consumed_total && st.count == 0},
        {"durationMs", duration_ms}
    };
}

json SyncPrimitives::run_readers_writers(
    const std::string& workload_id,
    int readers,
    int writers,
    int iterations,
    int delay_ms
) {
    RwSharedState st;
    ::pthread_rwlock_init(&st.rwlock, nullptr);
    ::pthread_mutex_init(&st.emit_mutex, nullptr);

    int total = readers + writers;
    std::vector<pthread_t> tids(static_cast<size_t>(total));
    std::vector<RwArg> args(static_cast<size_t>(total));

    long long t0 = now_ms();
    for (int i = 0; i < readers; ++i) {
        args[i] = {workload_id, i, iterations, delay_ms, false, &st};
        ::pthread_create(&tids[i], nullptr, rw_worker_fn, &args[i]);
    }
    for (int i = 0; i < writers; ++i) {
        args[readers + i] = {workload_id, i, iterations, delay_ms, true, &st};
        ::pthread_create(&tids[readers + i], nullptr, rw_worker_fn, &args[readers + i]);
    }
    for (int i = 0; i < total; ++i) ::pthread_join(tids[i], nullptr);

    long long duration_ms = std::max(1LL, now_ms() - t0);
    ::pthread_rwlock_destroy(&st.rwlock);
    ::pthread_mutex_destroy(&st.emit_mutex);

    return {
        {"workloadId", workload_id},
        {"executionMode", "REAL_PTHREAD_ENGINE"},
        {"readers", readers},
        {"writers", writers},
        {"iterations", iterations},
        {"expectedFinalValue", writers * iterations},
        {"actualFinalValue", st.shared_value},
        {"integrityVerified", st.shared_value == writers * iterations},
        {"durationMs", duration_ms}
    };
}

json SyncPrimitives::run_dining_philosophers(
    const std::string& workload_id,
    int philosophers,
    int rounds,
    const std::string& strategy,
    int delay_ms
) {
    PhilTableState tbl;
    tbl.n = philosophers;
    tbl.forks.resize(static_cast<size_t>(philosophers));
    for (int i = 0; i < philosophers; ++i) ::pthread_mutex_init(&tbl.forks[i], nullptr);
    ::pthread_mutex_init(&tbl.emit_mutex, nullptr);

    std::vector<pthread_t> tids(static_cast<size_t>(philosophers));
    std::vector<PhilArg> args(static_cast<size_t>(philosophers));

    long long t0 = now_ms();
    for (int i = 0; i < philosophers; ++i) {
        args[i] = {workload_id, i, rounds, delay_ms, strategy, &tbl, 0};
        ::pthread_create(&tids[i], nullptr, philosopher_fn, &args[i]);
    }

    int total_meals = 0;
    json phil_summary = json::array();
    for (int i = 0; i < philosophers; ++i) {
        ::pthread_join(tids[i], nullptr);
        total_meals += args[i].meals_eaten;
        phil_summary.push_back({{"philosopher", i}, {"mealsEaten", args[i].meals_eaten}});
    }
    long long duration_ms = std::max(1LL, now_ms() - t0);

    for (int i = 0; i < philosophers; ++i) ::pthread_mutex_destroy(&tbl.forks[i]);
    ::pthread_mutex_destroy(&tbl.emit_mutex);

    return {
        {"workloadId", workload_id},
        {"executionMode", "REAL_PTHREAD_ENGINE"},
        {"philosophers", philosophers},
        {"rounds", rounds},
        {"strategy", strategy},
        {"totalMealsEaten", total_meals},
        {"deadlockFree", total_meals == philosophers * rounds},
        {"durationMs", duration_ms},
        {"summary", phil_summary}
    };
}

} // namespace nexsys

#endif

