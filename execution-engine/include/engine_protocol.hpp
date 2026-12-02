#pragma once
#include <string>
#include <iostream>
#include "json.hpp"

namespace nexsys {

using json = nlohmann::json;

struct EngineMessage {
    std::string msg_type; // "RES", "EVT", "ERR"
    std::string req_id;
    std::string status;
    json data;
    std::string error;

    std::string to_json_string() const {
        json j;
        j["msg_type"] = msg_type;
        if (!req_id.empty()) j["req_id"] = req_id;
        if (!status.empty()) j["status"] = status;
        if (!data.is_null() && !data.empty()) j["data"] = data;
        if (!error.empty()) j["error"] = error;
        return j.dump();
    }

    void emit() const {
        std::cout << to_json_string() << "\n" << std::flush;
    }
};

inline void emit_event(const std::string& event_name, const std::string& workload_id, const json& details) {
    json evt_data = details;
    evt_data["event"] = event_name;
    evt_data["workload_id"] = workload_id;

    EngineMessage msg;
    msg.msg_type = "EVT";
    msg.status = "EVENT";
    msg.data = evt_data;
    msg.emit();
}

inline void emit_response(const std::string& req_id, const std::string& status, const json& result_data) {
    EngineMessage msg;
    msg.msg_type = "RES";
    msg.req_id = req_id;
    msg.status = status;
    msg.data = result_data;
    msg.emit();
}

inline void emit_error(const std::string& req_id, const std::string& error_message) {
    EngineMessage msg;
    msg.msg_type = "ERR";
    msg.req_id = req_id;
    msg.status = "ERROR";
    msg.error = error_message;
    msg.emit();
}

} // namespace nexsys

