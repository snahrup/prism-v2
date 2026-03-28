import requests

BASE_URL = "http://localhost:3788"
HEADERS = {"Content-Type": "application/json"}
TIMEOUT = 30


def test_cross_endpoint_message_workflow():
    session_a = None
    session_b = None
    try:
        # 1) Register session A
        payload_a = {"project": "test-project-A", "pid": 10001}
        resp = requests.post(f"{BASE_URL}/api/sessions/register", json=payload_a, headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Session A register failed: {resp.text}"
        data_a = resp.json()
        assert data_a.get("ok") is True
        session_a = data_a.get("data", {}).get("sessionId")
        session_a_name = data_a.get("data", {}).get("sessionName")
        assert isinstance(session_a, str) and session_a != ""

        # 2) Register session B
        payload_b = {"project": "test-project-B", "pid": 10002}
        resp = requests.post(f"{BASE_URL}/api/sessions/register", json=payload_b, headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Session B register failed: {resp.text}"
        data_b = resp.json()
        assert data_b.get("ok") is True
        session_b = data_b.get("data", {}).get("sessionId")
        session_b_name = data_b.get("data", {}).get("sessionName")
        assert isinstance(session_b, str) and session_b != ""

        # 3) POST /api/messages from session A mentioning session B
        message_content = f"Hello session {session_b_name} from session {session_a_name}"
        message_payload = {
            "content": message_content,
            "type": "info",
            "fromSession": session_a
        }
        resp = requests.post(f"{BASE_URL}/api/messages", json=message_payload, headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Post message failed: {resp.text}"
        message_data = resp.json()
        assert message_data.get("ok") is True

        # 4) GET /api/messages/unread/:sessionBId — verify message received
        resp = requests.get(f"{BASE_URL}/api/messages/unread/{session_b}", headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Get unread for session B failed: {resp.text}"
        unread_data = resp.json()
        assert unread_data.get("ok") is True
        messages = unread_data.get("data", [])
        # At least one message should mention session B's name or session A's ID in fromSession
        assert any(
            (msg.get("content") and session_b_name in msg["content"]) and (msg.get("fromSession") == session_a)
            for msg in messages
        ), "Unread messages do not include expected message from session A mentioning session B"

        # 5) GET /api/messages?fromSession=sessionA — verify message appears filtered
        resp = requests.get(f"{BASE_URL}/api/messages", params={"fromSession": session_a}, headers=HEADERS, timeout=TIMEOUT)
        assert resp.status_code == 200, f"Get messages by fromSession failed: {resp.text}"
        filtered_data = resp.json()
        assert filtered_data.get("ok") is True
        filtered_messages = filtered_data.get("data", [])
        assert any(
            (msg.get("content") == message_content and msg.get("fromSession") == session_a)
            for msg in filtered_messages
        ), "Filtered messages by fromSession does not include the sent message"

    finally:
        # Cleanup: Delete registered sessions if possible
        if session_a:
            try:
                requests.delete(f"{BASE_URL}/api/sessions/{session_a}", headers=HEADERS, timeout=TIMEOUT)
            except Exception:
                pass
        if session_b:
            try:
                requests.delete(f"{BASE_URL}/api/sessions/{session_b}", headers=HEADERS, timeout=TIMEOUT)
            except Exception:
                pass


test_cross_endpoint_message_workflow()