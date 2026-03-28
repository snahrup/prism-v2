import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_list_actions():
    url = f"{BASE_URL}/api/actions"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
        assert response.status_code == 200, f"Expected status 200 but got {response.status_code}"
        json_resp = response.json()
        assert isinstance(json_resp, dict), "Response is not a JSON object"
        assert "ok" in json_resp, "Response missing 'ok' field"
        assert json_resp["ok"] is True, "'ok' field is not True"
        assert "data" in json_resp, "Response missing 'data' field"
        # data can be any dict/object - possibly containing an array or dict of actions
        assert isinstance(json_resp["data"], dict), "'data' field is not a dictionary"
        # It's allowed to be empty list or dict, no constraints on contents beyond format
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_list_actions()