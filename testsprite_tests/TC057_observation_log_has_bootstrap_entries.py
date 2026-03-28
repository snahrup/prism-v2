import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_observation_log_has_bootstrap_entries():
    url = f"{BASE_URL}/api/observations"
    try:
        response = requests.get(url, timeout=TIMEOUT)
        response.raise_for_status()
        data = response.json()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"
    except ValueError:
        assert False, "Response not JSON"

    # The response should contain an array of observations; guess key could be 'data' or similar
    # Based on other tests, likely response shape: {ok:true, data:[observations]} or similar
    # But no strict schema given; we check for presence of at least one observation with required fields and "bootstrap" in summary or type

    # Validate the general structure
    assert isinstance(data, dict), "Response JSON root is not a dict"
    # Sweep for observations in data or data.observations or data.results or top-level array
    observations = None
    # Try common patterns:
    if data.get("ok") is True:
        for key in ("data", "observations", "results"):
            if key in data and isinstance(data[key], list):
                observations = data[key]
                break
    if observations is None:
        # fallback: if data itself is list
        if isinstance(data, list):
            observations = data
    assert observations is not None, "No observations list found in response"

    # Find at least one observation that indicates bootstrap complete
    bootstrap_observations = [
        obs for obs in observations
        if (
            isinstance(obs, dict) and
            any(
                (("bootstrap" in str(value).lower()) for value in obs.values())
            )
        )
    ]
    assert len(bootstrap_observations) > 0, "No bootstrap observation found in observations"

    # For at least one bootstrap observation validate required fields exist and not empty
    found = False
    for obs in bootstrap_observations:
        if all(field in obs for field in ("agentId", "type", "summary", "timestamp")):
            if all(obs[field] is not None and obs[field] != "" for field in ("agentId", "type", "summary", "timestamp")):
                found = True
                break
    assert found, "Bootstrap observation missing required fields or fields are empty"


test_observation_log_has_bootstrap_entries()