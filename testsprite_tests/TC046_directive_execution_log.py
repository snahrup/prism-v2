import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_directive_execution_log():
    headers = {
        "Accept": "application/json"
    }

    # Test 1: GET /api/directives/log without parameters
    try:
        response = requests.get(f"{BASE_URL}/api/directives/log", headers=headers, timeout=TIMEOUT)
        assert response.status_code == 200, f"Expected status 200, got {response.status_code}"
        data = response.json()
        assert isinstance(data, dict), "Response JSON is not a dictionary"
        # It's expected to return execution history, may be empty
        # Should be an array at some key - response structure is not fully described.
        # Assume the response is an array or object containing a list in a key called 'data' or directly a list.
        # Let's check if a list is returned or if data has a key with list.
        if isinstance(data, list):
            logs = data
        elif "data" in data and isinstance(data["data"], list):
            logs = data["data"]
        else:
            # fallback: find any list in the top-level keys
            logs = []
            for v in data.values():
                if isinstance(v, list):
                    logs = v
                    break
        assert isinstance(logs, list), "Execution log is not a list"
    except Exception as e:
        assert False, f"Request without limit failed: {e}"

    # Test 2: GET /api/directives/log with ?limit=5
    try:
        params = {"limit": 5}
        response_limit = requests.get(f"{BASE_URL}/api/directives/log", headers=headers, params=params, timeout=TIMEOUT)
        assert response_limit.status_code == 200, f"Expected status 200, got {response_limit.status_code}"
        data_limit = response_limit.json()
        if isinstance(data_limit, list):
            logs_limit = data_limit
        elif "data" in data_limit and isinstance(data_limit["data"], list):
            logs_limit = data_limit["data"]
        else:
            logs_limit = []
            for v in data_limit.values():
                if isinstance(v, list):
                    logs_limit = v
                    break
        assert isinstance(logs_limit, list), "Execution log with limit is not a list"
        assert len(logs_limit) <= 5, f"Expected length <= 5, got {len(logs_limit)}"
    except Exception as e:
        assert False, f"Request with limit=5 failed: {e}"

test_directive_execution_log()