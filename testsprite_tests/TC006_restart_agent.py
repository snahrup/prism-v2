import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Content-Type": "application/json",
    "Accept": "application/json",
}

def test_restart_agent():
    restart_url = f"{BASE_URL}/api/agents/chat/restart"
    get_agent_url = f"{BASE_URL}/api/agents/chat"

    # POST /api/agents/chat/restart - restart the chat agent
    try:
        restart_resp = requests.post(restart_url, headers=HEADERS, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"POST restart request failed: {e}"

    assert restart_resp.status_code == 200, f"Expected status 200 but got {restart_resp.status_code}"
    try:
        restart_json = restart_resp.json()
    except ValueError:
        assert False, "Restart response is not valid JSON"

    assert restart_json.get("ok") is True, f"Expected ok:true in restart response but got {restart_json}"

    # GET /api/agents/chat - verify agent is still healthy after restart
    try:
        agent_resp = requests.get(get_agent_url, headers=HEADERS, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"GET agent request failed: {e}"

    assert agent_resp.status_code == 200, f"Expected status 200 but got {agent_resp.status_code}"
    try:
        agent_json = agent_resp.json()
    except ValueError:
        assert False, "Agent response is not valid JSON"

    assert agent_json.get("ok") is True, f"Expected ok:true in agent response but got {agent_json}"
    data = agent_json.get("data")
    assert data is not None, "Agent response missing 'data' field"

    # Validate agent fields and status
    agent_id = data.get("agentId")
    assert agent_id == "chat", f"Expected agentId 'chat' but got '{agent_id}'"
    status = data.get("status")
    valid_statuses = {"healthy", "degraded", "failed", "stopped"}
    assert status in valid_statuses, f"Agent status '{status}' not in valid statuses {valid_statuses}"
    assert status == "healthy", f"Expected agent status 'healthy' after restart but got '{status}'"

    # Additional sanity checks on numeric fields
    error_count = data.get("errorCount")
    uptime = data.get("uptime")
    circuit_state = data.get("circuitState")

    assert isinstance(error_count, (int, float)), f"errorCount should be a number but got {error_count}"
    assert isinstance(uptime, (int, float)), f"uptime should be a number but got {uptime}"
    assert isinstance(circuit_state, str), f"circuitState should be a string but got {circuit_state}"

test_restart_agent()