#pragma once

#include <string>
#include "engine_protocol.hpp"

namespace nexsys {

class SyncPrimitives {
public:
    static json run_producer_consumer(
        const std::string& workload_id,
        int buffer_size,
        int producers,
        int consumers,
        int items_per_producer,
        int delay_ms
    );

    static json run_readers_writers(
        const std::string& workload_id,
        int readers,
        int writers,
        int iterations,
        int delay_ms
    );

    static json run_dining_philosophers(
        const std::string& workload_id,
        int philosophers,
        int rounds,
        const std::string& strategy,
        int delay_ms
    );
};

} // namespace nexsys

