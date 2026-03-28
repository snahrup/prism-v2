import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}


def test_session_heartbeat():
    # Step 1: Register a new session
    register_payload = {"project": "test-project", "pid": 12345}
    session_id = None
    try:
        register_resp = requests.post(
            f"{BASE_URL}/api/sessions/register",
            json=register_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert register_resp.status_code == 200, f"Unexpected status: {register_resp.status_code}"
        register_json = register_resp.json()
        assert register_json.get("ok") is True, "Register session response ok field is not True"
        data = register_json.get("data")
        assert data, "Register session response missing data"
        session_id = data.get("sessionId")
        assert isinstance(session_id, str) and session_id.strip(), "Invalid sessionId returned"

        # Step 2: POST heartbeat to /api/sessions/:id/heartbeat
        heartbeat_resp = requests.post(
            f"{BASE_URL}/api/sessions/{session_id}/heartbeat",
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert heartbeat_resp.status_code == 200, f"Heartbeat returned status {heartbeat_resp.status_code}"
        heartbeat_json = heartbeat_resp.json()
        assert heartbeat_json.get("ok") is True or heartbeat_json.get("ok") is None or heartbeat_json.get("ok") == True, "Heartbeat response ok field is not True or missing"

        # Step 3: GET session list and verify the session is active
        sessions_resp = requests.get(f"{BASE_URL}/api/sessions", headers=HEADERS, timeout=TIMEOUT)
        assert sessions_resp.status_code == 200, f"Sessions list returned status {sessions_resp.status_code}"
        sessions_json = sessions_resp.json()
        assert sessions_json.get("ok") is True, "Sessions list response ok field is not True"
        sessions_data = sessions_json.get("data")
        assert isinstance(sessions_data, list), "Sessions list data is not a list"

        matching_sessions = [s for s in sessions_data if s.get("id") == session_id or s.get("sessionId") == session_id]
        assert len(matching_sessions) == 1, "Registered session not found in session list"
        session_obj = matching_sessions[0]
        status = session_obj.get("status")
        assert status == "active", f"Session status expected 'active' but got '{status}'"

    finally:
        # Cleanup: End the session to avoid leftover state
        if session_id:
            try:
                requests.delete(f"{BASE_URL}/api/sessions/{session_id}", headers=HEADERS, timeout=TIMEOUT)
            except Exception:
                pass


test_session_heartbeat()