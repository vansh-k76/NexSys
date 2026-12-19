# NexSys — WSL2 & Native Linux Execution Setup Manual
**Document Version:** 2.0.0  
**Target Environment:** Windows 11 + WSL2 (Ubuntu 22.04 / 24.04 LTS) or Native Linux  

---

## 1. Why WSL2 / Linux?
NexSys operates in two seamlessly bridged execution modes:
1. **Native POSIX Engine Mode (`POSIX_NATIVE`):** Compiles `execution-engine/bin/nexsys_engine` (C++17) to execute real Linux syscalls (`fork()`, `execve()`, `waitpid()`, `pipe()`, `pthread_create()`, `sem_init()`, `pthread_rwlock_t`), kernel `/proc/{stat,meminfo,loadavg}` telemetry, and `getrusage(RUSAGE_CHILDREN)`.
2. **Host Supervisor Mode (`HOST_SUPERVISOR`):** Automatically engages on Windows when WSL2 is unavailable, using Node.js child processes, OS `worker_threads`, and `SharedArrayBuffer` atomics so all 13 dashboard views and multi-core benchmarks function without Linux installed.

---

## 2. Installing WSL2 & Build Toolchain (Windows 11)
Run in an elevated PowerShell prompt:
```powershell
wsl --install -d Ubuntu-24.04
```
Reboot if prompted, then inside the Ubuntu shell install build & audit dependencies:
```bash
sudo apt update && sudo apt install -y \
  build-essential g++ cmake make \
  nodejs npm sqlite3 \
  valgrind gdb
```
Verify versions:
```bash
g++ --version     # Must be GCC 9+ for full C++17 <optional> & <filesystem>
valgrind --version
node --version    # v18+ LTS recommended
```

---

## 3. Compiling the Native C++17 Execution Engine
From the repository root inside WSL2:
```bash
bash scripts/build_engine.sh
```
Or directly via `make`:
```bash
cd execution-engine
make clean && make all
```
The binary will be created at `execution-engine/bin/nexsys_engine`.

---

## 4. Running Valgrind & AddressSanitizer Audits (Phase 11 QA)
Run the automated C++17 memory & undefined-behavior audit script inside WSL2/Linux:
```bash
bash scripts/audit_engine.sh
```
This script runs:
1. **ASan + UBSan Compilation (`make asan`):** Compiles with `-fsanitize=address,undefined -fno-omit-frame-pointer -g` and runs `execution-engine/bin/engine_unit_tests`.
2. **Valgrind Full Leak Check (`make valgrind`):** Runs:
   ```bash
   valgrind --leak-check=full --show-leak-kinds=all --track-origins=yes --error-exitcode=1 \
     sh -c 'printf "{\"command\":\"SCHEDULER_COMPARE\",\"processes\":[{\"id\":\"P1\",\"arrival_time\":0,\"burst_time\":5,\"priority\":1},{\"id\":\"P2\",\"arrival_time\":1,\"burst_time\":3,\"priority\":2}],\"time_quantum\":2}\n" | ./bin/nexsys_engine'
   ```

---

## 5. Launching NexSys Full-Stack inside WSL2
```bash
npm --prefix backend install
npm --prefix frontend install
npm run build
bash scripts/dev.sh
```
Open **http://localhost:5173** and confirm the bottom sidebar displays `Engine: POSIX_NATIVE` and `Host OS: linux`.

