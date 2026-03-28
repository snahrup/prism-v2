import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json"
}

def test_observation_stats():
    # Test without query parameter
    url_all = f"{BASE_URL}/api/observations/stats"
    try:
        response_all = requests.get(url_all, headers=HEADERS, timeout=TIMEOUT)
        response_all.raise_for_status()
        data_all = response_all.json()
        assert isinstance(data_all, dict), "Response should be a JSON object"
        # Expect aggregate counts grouped by agent and/or type
        # We expect keys indicating counts grouped by agent or type
        # Example structure: { "byAgent": {...}, "byType": {...} }
        has_valid_grouping = False
        if "byAgent" in data_all and isinstance(data_all["byAgent"], dict):
            has_valid_grouping = True
            for k, v in data_all["byAgent"].items():
                assert isinstance(k, str), "Agent key should be a string"
                assert isinstance(v, int), "Count value should be integer"
        if "byType" in data_all and isinstance(data_all["byType"], dict):
            has_valid_grouping = True
            for k, v in data_all["byType"].items():
                assert isinstance(k, str), "Type key should be a string"
                assert isinstance(v, int), "Count value should be integer"
        assert has_valid_grouping, "Response should contain grouping by agent and/or type"

    except (requests.RequestException, AssertionError) as e:
        raise AssertionError(f"Failed observation stats without parameters: {e}")

    # Test with query parameter ?hours=1
    url_hours = f"{BASE_URL}/api/observations/stats?hours=1"
    try:
        response_hours = requests.get(url_hours, headers=HEADERS, timeout=TIMEOUT)
        response_hours.raise_for_status()
        data_hours = response_hours.json()
        assert isinstance(data_hours, dict), "Response should be a JSON object"
        has_valid_grouping = False
        if "byAgent" in data_hours and isinstance(data_hours["byAgent"], dict):
            has_valid_grouping = True
            for k, v in data_hours["byAgent"].items():
                assert isinstance(k, str), "Agent key should be a string"
                assert isinstance(v, int), "Count value should be integer"
        if "byType" in data_hours and isinstance(data_hours["byType"], dict):
            has_valid_grouping = True
            for k, v in data_hours["byType"].items():
                assert isinstance(k, str), "Type key should be a string"
                assert isinstance(v, int), "Count value should be integer"
        assert has_valid_grouping, "Response should contain grouping by agent and/or type"

    except (requests.RequestException, AssertionError) as e:
        raise AssertionError(f"Failed observation stats with ?hours=1: {e}")

test_observation_stats()