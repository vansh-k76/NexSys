#pragma once

#include "engine_protocol.hpp"
#include <cstdint>
#include <string>

namespace nexsys {

struct ProcCpuCounters {
  uint64_t user = 0;
  uint64_t nice = 0;
  uint64_t system = 0;
  uint64_t idle = 0;
  uint64_t iowait = 0;
  uint64_t irq = 0;
  uint64_t softirq = 0;
};

struct TelemetrySnapshot {
  bool procfsAvailable = false;
  double cpuPercent = 0.0;
  double userPercent = 0.0;
  double systemPercent = 0.0;
  double iowaitPercent = 0.0;
  uint64_t memTotalKb = 0;
  uint64_t memFreeKb = 0;
  uint64_t memAvailableKb = 0;
  uint64_t buffersKb = 0;
  uint64_t cachedKb = 0;
  double loadAvg1m = 0.0;
  double loadAvg5m = 0.0;
  double loadAvg15m = 0.0;
  uint64_t runnableEntities = 0;
  uint64_t totalEntities = 0;
  double childUserCpuMs = 0.0;
  double childSystemCpuMs = 0.0;
  long childMaxRssKb = 0;
};

class TelemetryProbe {
public:
  static TelemetrySnapshot collectSnapshot(int sampleWindowMs = 100);
  static nlohmann::json snapshotToJson(const TelemetrySnapshot& snap);
  static bool parseProcStatLine(const std::string& content, ProcCpuCounters& out);
  static bool parseProcMeminfo(const std::string& content, TelemetrySnapshot& snap);
  static bool parseProcLoadavg(const std::string& content, TelemetrySnapshot& snap);
};

} // namespace nexsys

