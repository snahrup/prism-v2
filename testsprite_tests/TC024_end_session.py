import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}


def test_end_session():
    session_id = None
    try:
        # Register a session
        register_payload = {"project": "test-project", "pid": 12345}
        reg_resp = requests.post(f"{BASE_URL}/api/sessions/register", json=register_payload, headers=HEADERS, timeout=TIMEOUT)
        assert reg_resp.status_code == 200, f"Expected 200 on session register, got {reg_resp.status_code}"
        reg_data = reg_resp.json()
        assert reg_data.get("ok") is True, f"Register response ok should be True, got {reg_data}"
        data = reg_data.get("data")
        assert data is not None, "Response missing data field on register"
        session_id = data.get("sessionId")
        assert isinstance(session_id, str) and session_id, "Missing or invalid sessionId on register"

        # DELETE /api/sessions/:id to end session
        del_resp = requests.delete(f"{BASE_URL}/api/sessions/{session_id}", headers=HEADERS, timeout=TIMEOUT)
        assert del_resp.status_code == 200, f"Expected 200 on session delete, got {del_resp.status_code}"

        # GET /api/sessions and verify session status is 'ended'
        sessions_resp = requests.get(f"{BASE_URL}/api/sessions", headers=HEADERS, timeout=TIMEOUT)
        assert sessions_resp.status_code == 200, f"Expected 200 on sessions list, got {sessions_resp.status_code}"
        sessions_data = sessions_resp.json()
        assert sessions_data.get("ok") is True, f"Sessions list response ok should be True, got {sessions_data}"
        sessions_list = sessions_data.get("data")
        assert isinstance(sessions_list, list), "Sessions list data is not a list"
        # Find session by id
        found_session = None
        for session in sessions_list:
            if session.get("id") == session_id or session.get("sessionId") == session_id:
                found_session = session
                break
        assert found_session is not None, f"Ended session with id {session_id} not found in sessions list"
        # Check the status is 'ended'
        status = found_session.get("status")
        assert status == "ended", f"Session status expected 'ended', got '{status}'"

    finally:
        # Cleanup: ensure session is deleted if created and not already deleted
        if session_id:
            try:
                requests.delete(f"{BASE_URL}/api/sessions/{session_id}", headers=HEADERS, timeout=TIMEOUT)
            except Exception:
                pass


test_end_session()