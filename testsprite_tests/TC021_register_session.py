import requests

def test_register_session():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/sessions/register"
    headers = {
        "Content-Type": "application/json"
    }
    payload = {
        "project": "test-project",
        "pid": 12345
    }
    timeout = 30

    try:
        response = requests.post(url, json=payload, headers=headers, timeout=timeout)
        assert response.status_code == 200, f"Expected status 200 but got {response.status_code}"
        resp_json = response.json()
        assert isinstance(resp_json, dict), "Response is not a JSON object"
        assert resp_json.get("ok") is True, "Response 'ok' field is not True"
        data = resp_json.get("data")
        assert data is not None and isinstance(data, dict), "'data' field missing or not a dict"
        session_id = data.get("sessionId")
        session_name = data.get("sessionName")
        registered_at = data.get("registeredAt")
        assert session_id is not None and isinstance(session_id, str) and session_id.strip() != "", "Missing or invalid 'sessionId'"
        assert session_name is not None and isinstance(session_name, str) and session_name.strip() != "", "Missing or invalid 'sessionName'"
        assert registered_at is not None and (isinstance(registered_at, str) or isinstance(registered_at, int)), "Missing or invalid 'registeredAt'"
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_register_session()