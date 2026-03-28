import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json"
}

def test_query_observations():
    # Test without limit parameter
    url = f"{BASE_URL}/api/observations"
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request to {url} failed: {e}"
    data = response.json()

    assert isinstance(data, dict), "Response is not a JSON object"
    # The observations should be an array in the response
    # The PRD is not explicit about root keys, assume observations are in data array or root list.
    # We'll accept either a list or a dict containing an array under "data" or "observations"
    observations = None
    if isinstance(data, list):
        observations = data
    elif isinstance(data, dict):
        # Try some common keys
        if "data" in data and isinstance(data["data"], list):
            observations = data["data"]
        elif "observations" in data and isinstance(data["observations"], list):
            observations = data["observations"]
        else:
            # If keys don't exist, try to find an array with observations by keys presence
            # fallback - if keys not found
            observations = None
    if observations is None:
        # fallback: try to find list of dict with expected keys in root dict
        # maybe the response is {ok:true, results: [...]}
        if "results" in data and isinstance(data["results"], list):
            observations = data["results"]

    assert observations is not None, "Could not locate observations array in response"
    assert isinstance(observations, list), "Observations is not a list"

    # Each observation should have agentId, type, summary, timestamp
    for observation in observations:
        assert isinstance(observation, dict), "Observation is not a dict"
        for required_key in ["agentId", "type", "summary", "timestamp"]:
            assert required_key in observation, f"Observation missing '{required_key}' field"
            assert observation[required_key] is not None, f"Observation '{required_key}' is None"

    # Test with limit=5 parameter
    url_limit = f"{BASE_URL}/api/observations?limit=5"
    try:
        response_limit = requests.get(url_limit, headers=HEADERS, timeout=TIMEOUT)
        response_limit.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request to {url_limit} failed: {e}"
    data_limit = response_limit.json()

    observations_limit = None
    if isinstance(data_limit, list):
        observations_limit = data_limit
    elif isinstance(data_limit, dict):
        if "data" in data_limit and isinstance(data_limit["data"], list):
            observations_limit = data_limit["data"]
        elif "observations" in data_limit and isinstance(data_limit["observations"], list):
            observations_limit = data_limit["observations"]
        elif "results" in data_limit and isinstance(data_limit["results"], list):
            observations_limit = data_limit["results"]

    assert observations_limit is not None, "Could not locate observations array in limited response"
    assert isinstance(observations_limit, list), "Limited observations is not a list"
    assert len(observations_limit) <= 5, f"Limited observations length {len(observations_limit)} exceeds 5"

    for observation in observations_limit:
        assert isinstance(observation, dict), "Observation in limited response is not a dict"
        for required_key in ["agentId", "type", "summary", "timestamp"]:
            assert required_key in observation, f"Limited observation missing '{required_key}' field"
            assert observation[required_key] is not None, f"Limited observation '{required_key}' is None"

test_query_observations()