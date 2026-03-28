import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_get_single_agent_health_by_id():
    agents_url = f"{BASE_URL}/api/agents"
    try:
        resp = requests.get(agents_url, timeout=TIMEOUT)
        resp.raise_for_status()
        agents_response = resp.json()
        assert isinstance(agents_response, dict), "Agents response is not a dict"
        agents = agents_response.get("agents") or agents_response.get("data") or []
        assert isinstance(agents, list) and len(agents) > 0, "Agents list is empty or invalid"
        agent_id = agents[0].get("id")
        assert agent_id, "Agent ID not found in agent data"

        agent_url = f"{BASE_URL}/api/agents/{agent_id}"
        resp = requests.get(agent_url, timeout=TIMEOUT)
        resp.raise_for_status()
        agent_json = resp.json()
        assert agent_json.get("ok") is True, f"Expected ok=True but got: {agent_json.get('ok')}"
        data = agent_json.get("data")
        assert isinstance(data, dict), "Agent detail data is not a dict"

        assert "health" in data, "'health' field missing in agent data"
        assert "uptime" in data, "'uptime' field missing in agent data"
        assert "last_error" in data, "'last_error' field missing in agent data"

    except requests.RequestException as e:
        assert False, f"HTTP request failed: {e}"
    except AssertionError as e:
        assert False, f"Assertion failed: {e}"


test_get_single_agent_health_by_id()
