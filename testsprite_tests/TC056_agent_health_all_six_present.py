import requests

def test_agent_health_all_six_present():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/agents"
    headers = {
        "Accept": "application/json"
    }

    try:
        response = requests.get(url, headers=headers, timeout=30)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request to {url} failed: {e}"

    json_data = response.json()
    assert isinstance(json_data, dict), "Response is not a JSON object"
    assert json_data.get("ok") is True, "Response 'ok' field is not True"
    data = json_data.get("data")
    assert data is not None, "'data' field missing in response"
    agents = data.get("agents")
    assert isinstance(agents, list), "'agents' is not a list"
    expected_agent_ids = {"chat", "listener", "memory", "summary", "task", "vision"}
    assert len(agents) == 6, f"Expected 6 agents but got {len(agents)}"

    returned_agent_ids = set()
    for agent in agents:
        agent_id = agent.get("agentId")
        assert isinstance(agent_id, str), "agentId is missing or not a string"
        returned_agent_ids.add(agent_id)
        status = agent.get("status")
        circuit_state = agent.get("circuitState")

        assert status == "healthy", f"Agent '{agent_id}' status expected 'healthy', got '{status}'"
        assert circuit_state == "closed", f"Agent '{agent_id}' circuitState expected 'closed', got '{circuit_state}'"

    missing_agents = expected_agent_ids - returned_agent_ids
    unexpected_agents = returned_agent_ids - expected_agent_ids
    assert not missing_agents, f"Missing agents: {missing_agents}"
    assert not unexpected_agents, f"Unexpected agents: {unexpected_agents}"

test_agent_health_all_six_present()