import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_health_check_returns_service_info():
    url = f"{BASE_URL}/api/health"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {str(e)}"

    assert response.status_code == 200, f"Expected status 200, got {response.status_code}"

    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    assert isinstance(data, dict), "Response JSON is not an object"

    # Check top-level keys and values
    assert "ok" in data, "'ok' field missing in response"
    assert data["ok"] is True, "'ok' field is not True"

    # The service info is expected in the response body:
    # The requirement is it contains ok:true, service:'prism-v2', numeric uptime, and numeric timestamp.

    # The exact structure is not fully specified, but likely at root or in a nested object.
    # We'll check root keys first.

    assert "service" in data, "'service' field missing in response"
    assert data["service"] == "prism-v2", f"Expected service 'prism-v2', got {data['service']}"

    assert "uptime" in data, "'uptime' field missing in response"
    uptime = data["uptime"]
    assert isinstance(uptime, (int, float)), f"Expected numeric uptime, got {type(uptime)}"

    assert "timestamp" in data, "'timestamp' field missing in response"
    timestamp = data["timestamp"]
    assert isinstance(timestamp, (int, float)), f"Expected numeric timestamp, got {type(timestamp)}"

test_health_check_returns_service_info()