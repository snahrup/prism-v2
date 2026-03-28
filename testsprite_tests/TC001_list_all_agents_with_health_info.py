import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_list_all_agents_with_health_info():
    url = f"{BASE_URL}/api/agents"
    try:
        response = requests.get(url, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request to {url} failed: {e}"

    json_data = None
    try:
        json_data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    assert isinstance(json_data, dict), "Response JSON root is not an object"
    assert "ok" in json_data, "'ok' field missing in response"
    assert json_data["ok"] is True, f"'ok' field is False: {json_data}"
    assert "data" in json_data, "'data' field missing in response"

    agents = json_data["data"]
    assert isinstance(agents, list), "'data' field is not a list"

    # Check that each agent contains health summary fields
    for agent in agents:
        assert isinstance(agent, dict), "Each agent entry must be an object"
        # Based on description, health summary fields might minimally include: id and status/health summary
        # Since no exact fields documented, check at least for 'id' and one health-related key
        assert "id" in agent, "Agent missing 'id' field"
        # At least one health summary field expected; check common probable fields:
        health_fields = ["status", "health", "uptime", "lastError", "last_error"]
        assert any(field in agent for field in health_fields), (
            f"Agent {agent.get('id')} missing health summary fields"
        )

test_list_all_agents_with_health_info()