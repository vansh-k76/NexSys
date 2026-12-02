cmake_minimum_required(VERSION 3.15)
project(nexsys_engine VERSION 1.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Compiler flags for strict safety and warnings
if(MSVC)
    add_compile_options(/W4 /EHsc)
else()
    add_compile_options(-Wall -Wextra -pedantic -Wconversion)
endif()

# Output directories
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_SOURCE_DIR}/bin)

include_directories(${CMAKE_CURRENT_SOURCE_DIR}/include)

# Main executable
add_executable(nexsys_engine
    src/main.cpp
    src/process_manager.cpp
    src/scheduler.cpp
    src/thread_manager.cpp
    src/sync_primitives.cpp
)

if(NOT WIN32)
    find_package(Threads REQUIRED)
    target_link_libraries(nexsys_engine PRIVATE Threads::Threads)
endif()

# Target properties
set_target_properties(nexsys_engine PROPERTIES OUTPUT_NAME "nexsys_engine")
