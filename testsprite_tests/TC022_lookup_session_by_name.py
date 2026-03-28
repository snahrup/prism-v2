import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_lookup_session_by_name():
    session_data = {
        "project": "test-project",
        "pid": 12345
    }
    headers = {
        "Content-Type": "application/json"
    }
    
    try:
        # Register a new session
        register_resp = requests.post(f"{BASE_URL}/api/sessions/register", json=session_data, headers=headers, timeout=TIMEOUT)
        assert register_resp.status_code == 200, f"Expected 200 but got {register_resp.status_code}"
        register_json = register_resp.json()
        assert register_json.get("ok") is True, "Register response 'ok' not True"
        data = register_json.get("data")
        assert data and "sessionName" in data and "sessionId" in data, "Missing sessionName or sessionId in response data"
        
        session_name = data["sessionName"]
        session_id = data["sessionId"]
        
        # Lookup the session by name
        lookup_resp = requests.get(f"{BASE_URL}/api/sessions/by-name/{session_name}", timeout=TIMEOUT)
        assert lookup_resp.status_code == 200, f"Expected 200 but got {lookup_resp.status_code}"
        lookup_json = lookup_resp.json()
        assert lookup_json.get("ok") is True, "Lookup response 'ok' not True"
        lookup_data = lookup_json.get("data")
        assert lookup_data is not None, "No session data returned in lookup"
        
        # Verify the returned session data matches what was registered
        assert lookup_data.get("sessionName") == session_name, "Session name mismatch"
        assert lookup_data.get("sessionId") == session_id, "Session ID mismatch"
        
    finally:
        # Clean up - delete the session registered
        if 'session_id' in locals():
            try:
                delete_resp = requests.delete(f"{BASE_URL}/api/sessions/{session_id}", timeout=TIMEOUT)
                # Accept 200 or 204 or even 404 if already deleted, just avoid exception
            except Exception:
                pass

test_lookup_session_by_name()