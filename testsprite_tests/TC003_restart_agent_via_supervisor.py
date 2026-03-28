import requests
import time

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
POLL_INTERVAL_SECONDS = 2
MAX_POLL_ATTEMPTS = 20

def test_restart_agent_via_supervisor():
    # Step 1: Get list of agents to find one with degraded status
    agents_resp = requests.get(f"{BASE_URL}/api/agents", timeout=TIMEOUT)
    assert agents_resp.status_code == 200, f"Expected 200, got {agents_resp.status_code}"
    agents_json = agents_resp.json()
    # Expecting agents_json to be a dict with a list under 'agents' or directly a list
    if isinstance(agents_json, dict):
        agents = agents_json.get('agents') or agents_json.get('data')
    else:
        agents = agents_json
    assert isinstance(agents, list), "Agents data should be a list"

    degraded_agent = None
    for agent in agents:
        status = agent.get("health", {}).get("status")
        if status and status.lower() == "degraded":
            degraded_agent = agent
            break

    assert degraded_agent is not None, "No agent with degraded status found to test restart"

    agent_id = degraded_agent.get("id")
    assert agent_id, "Degraded agent does not have an ID"

    try:
        # Step 2: Send POST /api/agents/:id/restart to restart degraded agent
        restart_resp = requests.post(f"{BASE_URL}/api/agents/{agent_id}/restart", timeout=TIMEOUT)
        assert restart_resp.status_code in (200, 202), f"Expected status 200 or 202, got {restart_resp.status_code}"

        # Step 3: Poll GET /api/agents/:id status until status is healthy or timeout
        for attempt in range(MAX_POLL_ATTEMPTS):
            agent_status_resp = requests.get(f"{BASE_URL}/api/agents/{agent_id}", timeout=TIMEOUT)
            assert agent_status_resp.status_code == 200, f"Polling attempt {attempt+1}: Expected 200, got {agent_status_resp.status_code}"
            agent_data = agent_status_resp.json()
            current_status = agent_data.get("health", {}).get("status")
            if current_status and current_status.lower() == "healthy":
                # Success: status is healthy now
                return
            time.sleep(POLL_INTERVAL_SECONDS)

        assert False, f"Agent status did not become healthy after {MAX_POLL_ATTEMPTS * POLL_INTERVAL_SECONDS} seconds of polling"
    except requests.RequestException as e:
        assert False, f"Request Exception occurred: {e}"

test_restart_agent_via_supervisor()
