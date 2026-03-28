import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Content-Type": "application/json"
}


def test_set_config_via_path():
    put_url = f"{BASE_URL}/api/config/another_setting"
    get_url = f"{BASE_URL}/api/config/another_setting"
    put_payload = {"value": "another_value"}

    # Send PUT request to set the config
    put_response = requests.put(put_url, json=put_payload, headers=HEADERS, timeout=TIMEOUT)
    assert put_response.status_code == 200, f"Expected status 200 from PUT but got {put_response.status_code}"

    # Send GET request to retrieve the config
    get_response = requests.get(get_url, headers=HEADERS, timeout=TIMEOUT)
    assert get_response.status_code == 200, f"Expected status 200 from GET but got {get_response.status_code}"

    data = get_response.json()
    # The response for GET /api/config/:key should directly show the value or an object containing the value
    # Because the PRD doesn't specify exact schema for this GET, accept if 'value' key is present and matches
    assert "value" in data, f"Expected 'value' field in response but got: {data}"
    assert data["value"] == put_payload["value"], f"Expected value '{put_payload['value']}' but got '{data['value']}'"


test_set_config_via_path()