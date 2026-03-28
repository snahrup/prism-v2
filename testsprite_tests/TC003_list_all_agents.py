import requests

def test_list_all_agents():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/agents"
    timeout = 30
    expected_agent_ids = {"chat", "listener", "memory", "summary", "task", "vision"}
    valid_status_values = {'healthy', 'degraded', 'failed', 'stopped'}

    try:
        response = requests.get(url, timeout=timeout)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request to {url} failed: {e}"

    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    assert "ok" in data, "'ok' field missing in response"
    assert data["ok"] is True, f"Expected ok:true but got {data.get('ok')}"
    assert "data" in data, "'data' field missing in response"
    agents = data["data"].get("agents")
    assert isinstance(agents, list), "'agents' is not a list"
    assert len(agents) == 6, f"Expected 6 agents but got {len(agents)}"

    agent_ids_found = set()
    for agent in agents:
        assert isinstance(agent, dict), "Each agent must be a dict"
        # Check required fields presence and type
        assert "agentId" in agent and isinstance(agent["agentId"], str), "agentId missing or not string"
        assert "status" in agent and agent["status"] in valid_status_values, \
            f"Invalid or missing status in agent {agent.get('agentId')}"
        assert "errorCount" in agent and isinstance(agent["errorCount"], (int, float)), \
            f"Invalid or missing errorCount in agent {agent.get('agentId')}"
        assert "circuitState" in agent and isinstance(agent["circuitState"], str), \
            f"Invalid or missing circuitState in agent {agent.get('agentId')}"
        assert "uptime" in agent and isinstance(agent["uptime"], (int, float)), \
            f"Invalid or missing uptime in agent {agent.get('agentId')}"
        agent_ids_found.add(agent["agentId"])

    missing_agents = expected_agent_ids - agent_ids_found
    extra_agents = agent_ids_found - expected_agent_ids
    assert not missing_agents, f"Missing expected agent IDs: {missing_agents}"
    assert not extra_agents, f"Unexpected extra agent IDs found: {extra_agents}"

test_list_all_agents()