import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}

def test_set_and_get_config():
    put_url = f"{BASE_URL}/api/config"
    get_url = f"{BASE_URL}/api/config/test_setting"

    put_payload = {"key": "test_setting", "value": "test_value"}

    try:
        # PUT request to set config
        put_response = requests.put(put_url, json=put_payload, headers=HEADERS, timeout=TIMEOUT)
        assert put_response.status_code == 200, f"Expected status 200 but got {put_response.status_code}"

        # GET request to retrieve config value
        get_response = requests.get(get_url, headers=HEADERS, timeout=TIMEOUT)
        assert get_response.status_code == 200, f"Expected status 200 but got {get_response.status_code}"

        # Validate the returned value
        json_data = get_response.json()
        # The value is expected inside the response. Since the PRD doesn't specify exact shape, 
        # we assume response JSON includes the key with the value as string.
        # For example, it might be: {"ok": true, "data": "test_value"} or just "test_value"
        # We'll handle common cases:
        if isinstance(json_data, dict):
            # Try to find the value in common keys
            if "value" in json_data:
                retrieved_value = json_data["value"]
            elif "data" in json_data:
                # data might itself be a string or dict with value
                if isinstance(json_data["data"], dict) and "value" in json_data["data"]:
                    retrieved_value = json_data["data"]["value"]
                else:
                    retrieved_value = json_data["data"]
            else:
                # fallback: response might be {ok:true, key:..., value:...}
                retrieved_value = json_data.get("value", None)
        else:
            # If response is just a string
            retrieved_value = json_data

        assert retrieved_value == "test_value", f"Expected value 'test_value' but got {retrieved_value}"

    except requests.RequestException as e:
        assert False, f"HTTP request failed: {e}"

test_set_and_get_config()