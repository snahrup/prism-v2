import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_get_agent_invalid_id_returns_error():
    url = f"{BASE_URL}/api/agents/nonexistent"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    # Verify status code 404
    assert response.status_code == 404, f"Expected status 404, got {response.status_code}"

    try:
        json_data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    # Verify response body contains ok:false and error message
    assert isinstance(json_data, dict), "Response JSON is not an object"
    assert json_data.get("ok") is False, "Expected ok:false in response"
    assert "error" in json_data and isinstance(json_data["error"], str) and json_data["error"].strip() != "", \
        "Expected non-empty error message in response"

test_get_agent_invalid_id_returns_error()