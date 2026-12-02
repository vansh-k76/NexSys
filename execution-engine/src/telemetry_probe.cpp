#include "telemetry_probe.hpp"
#include <fstream>
#include <sstream>
#include <thread>
#include <chrono>

#ifndef _WIN32
#include <sys/resource.h>
#endif

namespace nexsys {

bool TelemetryProbe::parseProcStatLine(const std::string& content, ProcCpuCounters& out) {
  std::istringstream iss(content);
  std::string line;
  while (std::getline(iss, line)) {
    if (line.rfind("cpu ", 0) == 0) {
      std::istringstream ls(line);
      std::string label;
      ls >> label >> out.user >> out.nice >> out.system >> out.idle >> out.iowait >> out.irq >> out.softirq;
      return true;
    }
  }
  return false;
}

bool TelemetryProbe::parseProcMeminfo(const std::string& content, TelemetrySnapshot& snap) {
  std::istringstream iss(content);
  std::string line;
  bool foundTotal = false;
  while (std::getline(iss, line)) {
    std::istringstream ls(line);
    std::string key;
    uint64_t value = 0;
    ls >> key >> value;
    if (key == "MemTotal:") {
      snap.memTotalKb = value;
      foundTotal = true;
    } else if (key == "MemFree:") {
      snap.memFreeKb = value;
    } else if (key == "MemAvailable:") {
      snap.memAvailableKb = value;
    } else if (key == "Buffers:") {
      snap.buffersKb = value;
    } else if (key == "Cached:") {
      snap.cachedKb = value;
    }
  }
  return foundTotal;
}

bool TelemetryProbe::parseProcLoadavg(const std::string& content, TelemetrySnapshot& snap) {
  std::istringstream iss(content);
  std::string entities;
  if (!(iss >> snap.loadAvg1m >> snap.loadAvg5m >> snap.loadAvg15m >> entities)) {
    return false;
  }
  const auto slashPos = entities.find('/');
  if (slashPos != std::string::npos) {
    snap.runnableEntities = static_cast<uint64_t>(std::stoull(entities.substr(0, slashPos)));
    snap.totalEntities = static_cast<uint64_t>(std::stoull(entities.substr(slashPos + 1)));
  }
  return true;
}

TelemetrySnapshot TelemetryProbe::collectSnapshot(int sampleWindowMs) {
  TelemetrySnapshot snap;

#ifndef _WIN32
  auto readAll = [](const char* filePath) -> std::string {
    std::ifstream in(filePath);
    if (!in.is_open()) return "";
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
  };

  ProcCpuCounters t1, t2;
  std::string stat1 = readAll("/proc/stat");
  if (!stat1.empty() && parseProcStatLine(stat1, t1)) {
    std::this_thread::sleep_for(std::chrono::milliseconds(sampleWindowMs));
    std::string stat2 = readAll("/proc/stat");
    if (parseProcStatLine(stat2, t2)) {
      snap.procfsAvailable = true;
      uint64_t total1 = t1.user + t1.nice + t1.system + t1.idle + t1.iowait + t1.irq + t1.softirq;
      uint64_t total2 = t2.user + t2.nice + t2.system + t2.idle + t2.iowait + t2.irq + t2.softirq;
      uint64_t deltaTotal = (total2 > total1) ? (total2 - total1) : 1;
      uint64_t deltaIdle = (t2.idle + t2.iowait > t1.idle + t1.iowait)
                             ? ((t2.idle + t2.iowait) - (t1.idle + t1.iowait))
                             : 0;
      uint64_t deltaUser = ((t2.user + t2.nice) > (t1.user + t1.nice))
                             ? ((t2.user + t2.nice) - (t1.user + t1.nice))
                             : 0;
      uint64_t deltaSys = ((t2.system + t2.irq + t2.softirq) > (t1.system + t1.irq + t1.softirq))
                            ? ((t2.system + t2.irq + t2.softirq) - (t1.system + t1.irq + t1.softirq))
                            : 0;
      uint64_t deltaIo = (t2.iowait > t1.iowait) ? (t2.iowait - t1.iowait) : 0;

      snap.cpuPercent = 100.0 * static_cast<double>(deltaTotal - deltaIdle) / static_cast<double>(deltaTotal);
      snap.userPercent = 100.0 * static_cast<double>(deltaUser) / static_cast<double>(deltaTotal);
      snap.systemPercent = 100.0 * static_cast<double>(deltaSys) / static_cast<double>(deltaTotal);
      snap.iowaitPercent = 100.0 * static_cast<double>(deltaIo) / static_cast<double>(deltaTotal);
    }
  }

  parseProcMeminfo(readAll("/proc/meminfo"), snap);
  parseProcLoadavg(readAll("/proc/loadavg"), snap);

  struct rusage usage;
  if (getrusage(RUSAGE_CHILDREN, &usage) == 0) {
    snap.childUserCpuMs = static_cast<double>(usage.ru_utime.tv_sec) * 1000.0 +
                          static_cast<double>(usage.ru_utime.tv_usec) / 1000.0;
    snap.childSystemCpuMs = static_cast<double>(usage.ru_stime.tv_sec) * 1000.0 +
                            static_cast<double>(usage.ru_stime.tv_usec) / 1000.0;
    snap.childMaxRssKb = usage.ru_maxrss;
  }
#else
  (void)sampleWindowMs;
  snap.procfsAvailable = false;
#endif

  return snap;
}

nlohmann::json TelemetryProbe::snapshotToJson(const TelemetrySnapshot& snap) {
  nlohmann::json j;
  j["procfsAvailable"] = snap.procfsAvailable;
  j["cpuPercent"] = snap.cpuPercent;
  j["userPercent"] = snap.userPercent;
  j["systemPercent"] = snap.systemPercent;
  j["iowaitPercent"] = snap.iowaitPercent;
  j["memTotalKb"] = snap.memTotalKb;
  j["memFreeKb"] = snap.memFreeKb;
  j["memAvailableKb"] = snap.memAvailableKb;
  j["buffersKb"] = snap.buffersKb;
  j["cachedKb"] = snap.cachedKb;
  j["loadAvg1m"] = snap.loadAvg1m;
  j["loadAvg5m"] = snap.loadAvg5m;
  j["loadAvg15m"] = snap.loadAvg15m;
  j["runnableEntities"] = snap.runnableEntities;
  j["totalEntities"] = snap.totalEntities;
  j["childUserCpuMs"] = snap.childUserCpuMs;
  j["childSystemCpuMs"] = snap.childSystemCpuMs;
  j["childMaxRssKb"] = snap.childMaxRssKb;
  return j;
}

} // namespace nexsys

