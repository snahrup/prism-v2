import requests

BASE_URL = "http://localhost:3788"
HEADERS = {"Content-Type": "application/json"}
TIMEOUT = 30


def test_session_status_filter():
    session_active = None
    session_ended = None

    try:
        # Register an active session
        payload_active = {"project": "test-project-active", "pid": 12345}
        resp_active = requests.post(
            f"{BASE_URL}/api/sessions/register",
            json=payload_active,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp_active.status_code == 200, f"Unexpected status {resp_active.status_code} for register active session"
        data_active = resp_active.json()
        assert data_active.get("ok") is True, "Response ok field is not True for active session registration"
        session_active = data_active["data"]["sessionId"]

        # Register another session to end afterwards
        payload_end = {"project": "test-project-ended", "pid": 12346}
        resp_end = requests.post(
            f"{BASE_URL}/api/sessions/register",
            json=payload_end,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp_end.status_code == 200, f"Unexpected status {resp_end.status_code} for register session to end"
        data_end = resp_end.json()
        assert data_end.get("ok") is True, "Response ok field is not True for session to end registration"
        session_ended = data_end["data"]["sessionId"]

        # End the second session
        resp_delete = requests.delete(
            f"{BASE_URL}/api/sessions/{session_ended}",
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp_delete.status_code == 200, f"Unexpected status {resp_delete.status_code} for ending session"
        data_delete = resp_delete.json()
        assert data_delete.get("ok") is True, "Response ok field is not True for ending session"

        # GET active sessions and verify only active sessions returned
        resp_get_active = requests.get(
            f"{BASE_URL}/api/sessions",
            params={"status": "active"},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp_get_active.status_code == 200, f"Unexpected status {resp_get_active.status_code} getting active sessions"
        data_get_active = resp_get_active.json()
        assert data_get_active.get("ok") is True, "Response ok field is not True for getting active sessions"
        sessions_active = data_get_active.get("data", [])
        assert any(s["sessionId"] == session_active for s in sessions_active), "Registered active session not found in active sessions"
        # Verify no sessions with status other than 'active' are present
        for s in sessions_active:
            assert s.get("status") == "active", f"Non-active session found in active sessions list: {s}"

        # GET ended sessions and verify only ended sessions returned
        resp_get_ended = requests.get(
            f"{BASE_URL}/api/sessions",
            params={"status": "ended"},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp_get_ended.status_code == 200, f"Unexpected status {resp_get_ended.status_code} getting ended sessions"
        data_get_ended = resp_get_ended.json()
        assert data_get_ended.get("ok") is True, "Response ok field is not True for getting ended sessions"
        sessions_ended = data_get_ended.get("data", [])
        assert any(s["sessionId"] == session_ended for s in sessions_ended), "Ended session not found in ended sessions"
        # Verify no sessions with status other than 'ended' are present
        for s in sessions_ended:
            assert s.get("status") == "ended", f"Non-ended session found in ended sessions list: {s}"

    finally:
        # Cleanup: Ensure we delete the active session to not leave test artifacts
        if session_active:
            try:
                requests.delete(
                    f"{BASE_URL}/api/sessions/{session_active}",
                    headers=HEADERS,
                    timeout=TIMEOUT,
                )
            except Exception:
                pass
        # Already ended session is ended, no cleanup needed


test_session_status_filter()