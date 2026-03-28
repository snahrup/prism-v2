import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json",
}


def test_filter_observations_by_type():
    url = f"{BASE_URL}/api/observations"
    params = {"type": "agent-decision"}

    try:
        response = requests.get(url, headers=HEADERS, params=params, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    json_data = response.json()
    assert isinstance(json_data, dict), "Response is not a JSON object"
    assert json_data.get("ok") is True or json_data.get("ok") is None, "Response ok flag is false"
    # Some endpoints may or may not have 'ok' key; tolerate None

    observations = json_data.get("data") or json_data.get("observations") or json_data.get("results") or json_data.get("items") or []
    assert isinstance(observations, list), "Observations is not a list"

    for obs in observations:
        assert isinstance(obs, dict), "Observation is not a dict"
        assert obs.get("type") == "agent-decision", f"Observation has unexpected type: {obs.get('type')}"

    # If no observations returned, that is acceptable as long as no wrong types returned.


test_filter_observations_by_type()