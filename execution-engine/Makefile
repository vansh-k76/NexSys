CXX ?= g++
CXXFLAGS ?= -std=c++17 -Wall -Wextra -O2 -Iinclude -pthread
ASAN_FLAGS = -std=c++17 -Wall -Wextra -g -O1 -Iinclude -pthread -fsanitize=address,undefined -fno-omit-frame-pointer
TARGET_DIR = bin
TARGET = $(TARGET_DIR)/nexsys_engine
ASAN_TARGET = $(TARGET_DIR)/nexsys_engine_asan
UNIT_TEST_TARGET = $(TARGET_DIR)/engine_unit_tests
SRCS = src/main.cpp src/process_manager.cpp src/scheduler.cpp src/thread_manager.cpp src/sync_primitives.cpp src/telemetry_probe.cpp

all: $(TARGET)

$(TARGET): $(SRCS) include/engine_protocol.hpp include/process_manager.hpp include/scheduler.hpp include/thread_manager.hpp include/sync_primitives.hpp include/telemetry_probe.hpp
	@mkdir -p $(TARGET_DIR)
	$(CXX) $(CXXFLAGS) -o $@ $(SRCS)

asan: $(SRCS)
	@mkdir -p $(TARGET_DIR)
	$(CXX) $(ASAN_FLAGS) -o $(ASAN_TARGET) $(SRCS)
	$(CXX) $(ASAN_FLAGS) -o $(UNIT_TEST_TARGET) tests/engine_unit_tests.cpp src/scheduler.cpp

unit-tests:
	@mkdir -p $(TARGET_DIR)
	$(CXX) -std=c++17 -Wall -Wextra -Werror -O2 -Iinclude -o $(UNIT_TEST_TARGET) tests/engine_unit_tests.cpp src/scheduler.cpp
	./$(UNIT_TEST_TARGET)

valgrind: $(TARGET)
	valgrind --leak-check=full --show-leak-kinds=all --track-origins=yes --error-exitcode=1 \
		sh -c 'printf "{\"command\":\"SCHEDULER_COMPARE\",\"processes\":[{\"id\":\"P1\",\"arrival_time\":0,\"burst_time\":5,\"priority\":1},{\"id\":\"P2\",\"arrival_time\":1,\"burst_time\":3,\"priority\":2}],\"time_quantum\":2}\n" | ./$(TARGET)'

clean:
	rm -rf $(TARGET_DIR)

.PHONY: all asan unit-tests valgrind clean
