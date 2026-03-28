import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30


def test_filter_observations_by_agent():
    agents = ['chat', 'vision']
    headers = {
        "Accept": "application/json"
    }
    for agent in agents:
        try:
            resp = requests.get(f"{BASE_URL}/api/observations", params={"agent": agent}, headers=headers, timeout=TIMEOUT)
        except requests.RequestException as e:
            assert False, f"Request failed for agent '{agent}': {e}"

        assert resp.status_code == 200, f"Expected status 200 for agent '{agent}', got {resp.status_code}"

        try:
            json_data = resp.json()
        except ValueError:
            assert False, f"Response is not valid JSON for agent '{agent}'"

        # We expect the response to be a JSON array or an object with an array of entries.
        # The PRD and test plan do not specify the exact response structure for /api/observations?agent=...
        # We'll assume it returns a JSON array directly or an object with 'results' list field

        if isinstance(json_data, dict):
            # Try to find observations array in common keys
            if "results" in json_data and isinstance(json_data["results"], list):
                observations = json_data["results"]
            elif "data" in json_data and isinstance(json_data["data"], dict) and "observations" in json_data["data"]:
                observations = json_data["data"]["observations"]
            else:
                # Fallback: check if the top-level keys contain a list with agentId fields
                observations = []
                for v in json_data.values():
                    if isinstance(v, list):
                        observations = v
                        break
                else:
                    observations = []
        elif isinstance(json_data, list):
            observations = json_data
        else:
            observations = []

        # For each observation record, verify it has agentId and that it matches the filter
        for obs in observations:
            assert isinstance(obs, dict), f"Observation is not a dict for agent '{agent}': {obs}"
            agent_id = obs.get("agentId")
            assert agent_id == agent, f"Observation agentId '{agent_id}' does not match filter '{agent}'"


test_filter_observations_by_agent()