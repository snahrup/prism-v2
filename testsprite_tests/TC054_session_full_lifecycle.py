import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}


def test_session_full_lifecycle():
    session_id = None
    session_name = None
    try:
        # Step 1: POST /api/sessions/register {project:'lifecycle-test', pid:99999}
        register_payload = {"project": "lifecycle-test", "pid": 99999}
        resp = requests.post(f"{BASE_URL}/api/sessions/register", json=register_payload, headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Register session failed: {resp.text}"
        data = resp.json()
        assert data.get("ok") is True, f"Register session response not ok: {data}"
        assert "data" in data, "Missing 'data' in register session response"
        session_data = data["data"]
        session_id = session_data.get("sessionId")
        session_name = session_data.get("sessionName")
        assert isinstance(session_id, (str,int)), f"Invalid sessionId: {session_id}"
        assert isinstance(session_name, str) and session_name.strip(), f"Invalid sessionName: {session_name}"

        # Step 2: GET /api/sessions/by-name/:name to look it up
        resp = requests.get(f"{BASE_URL}/api/sessions/by-name/{session_name}", headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Lookup session by name failed: {resp.text}"
        data = resp.json()
        assert data.get("ok") is True, f"Lookup session response not ok: {data}"
        lookup_session = data.get("data")
        assert lookup_session, "Lookup session data missing"
        assert lookup_session.get("sessionId") == session_id, "Lookup sessionId mismatch"
        assert lookup_session.get("sessionName") == session_name, "Lookup sessionName mismatch"

        # Step 3: POST /api/sessions/:id/heartbeat to keep alive
        resp = requests.post(f"{BASE_URL}/api/sessions/{session_id}/heartbeat", headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Heartbeat failed: {resp.text}"
        data = resp.json()
        # Heartbeat response schema is not explicitly defined; assume at least 200 ok or {ok:true}
        # We can check if ok present and True or fallback to status code check
        if isinstance(data, dict):
            assert data.get("ok", True) is True, f"Heartbeat response not ok: {data}"

        # Verify the session status is 'active' after heartbeat by querying sessions?status=active
        resp = requests.get(f"{BASE_URL}/api/sessions?status=active", headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Get active sessions failed: {resp.text}"
        data = resp.json()
        assert data.get("ok") is True, f"Get active sessions response not ok: {data}"
        active_sessions = data.get("data", [])
        assert any(s.get("sessionId") == session_id and s.get("status") == "active" for s in active_sessions), \
            "Session not active after heartbeat"

        # Step 4: DELETE /api/sessions/:id to end
        resp = requests.delete(f"{BASE_URL}/api/sessions/{session_id}", headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Delete (end) session failed: {resp.text}"
        data = resp.json()
        assert data.get("ok") is True, f"Delete session response not ok: {data}"

        # Step 5: GET /api/sessions?status=ended to confirm ended
        resp = requests.get(f"{BASE_URL}/api/sessions?status=ended", headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Get ended sessions failed: {resp.text}"
        data = resp.json()
        assert data.get("ok") is True, f"Get ended sessions response not ok: {data}"
        ended_sessions = data.get("data", [])
        assert any(s.get("sessionId") == session_id and s.get("status") == "ended" for s in ended_sessions), \
            "Session not found with status ended after deletion"

    finally:
        # Cleanup: In case the session was not ended, try to delete it to avoid leftover state
        if session_id is not None:
            try:
                requests.delete(f"{BASE_URL}/api/sessions/{session_id}", headers=HEADERS, timeout=TIMEOUT)
            except Exception:
                pass


test_session_full_lifecycle()