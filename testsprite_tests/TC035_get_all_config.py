import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json"
}

def test_get_all_config():
    url = f"{BASE_URL}/api/config"
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    json_data = response.json()

    assert isinstance(json_data, dict), "Response is not a JSON object"
    # The response should contain key-value pairs representing configurations. 
    # Since the PRD does not specify exact keys, check the response is a dict with string keys.
    for key, value in json_data.items():
        assert isinstance(key, str), f"Config key is not a string: {key}"
    
    # Optionally assert at least one key-value pair is present
    assert len(json_data) > 0, "Config response is empty"


test_get_all_config()