import requests


BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}


def test_unread_messages():
    session_id = None
    message_id = None

    try:
        # Register a session
        register_resp = requests.post(
            f"{BASE_URL}/api/sessions/register",
            json={"project": "test-project", "pid": 12345},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert register_resp.status_code == 200
        register_data = register_resp.json()
        assert register_data.get("ok") is True
        data = register_data.get("data")
        assert data and "sessionId" in data
        session_id = data["sessionId"]

        # Send a message targeted at that session
        message_payload = {
            "content": "Message for unread test",
            "type": "info",
            "fromSession": session_id,
        }
        send_msg_resp = requests.post(
            f"{BASE_URL}/api/messages",
            json=message_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert send_msg_resp.status_code == 200
        send_msg_data = send_msg_resp.json()
        assert send_msg_data.get("ok") is True

        # GET unread messages for the session, expect the message to be returned as unread
        unread_resp_1 = requests.get(
            f"{BASE_URL}/api/messages/unread/{session_id}",
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert unread_resp_1.status_code == 200
        unread_data_1 = unread_resp_1.json()
        assert unread_data_1.get("ok") is True
        unread_messages_1 = unread_data_1.get("data")
        assert isinstance(unread_messages_1, list)
        # There should be at least one unread message matching our sent content (or fromSession)
        assert any(
            m.get("content") == message_payload["content"] and m.get("fromSession") == session_id
            for m in unread_messages_1
        )

        # Call again: unread messages should now be marked read or fewer/empty results
        unread_resp_2 = requests.get(
            f"{BASE_URL}/api/messages/unread/{session_id}",
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert unread_resp_2.status_code == 200
        unread_data_2 = unread_resp_2.json()
        assert unread_data_2.get("ok") is True
        unread_messages_2 = unread_data_2.get("data")
        assert isinstance(unread_messages_2, list)
        # The second call returns fewer or zero unread messages
        assert len(unread_messages_2) <= len(unread_messages_1)

    finally:
        # Cleanup: End the session
        if session_id:
            try:
                requests.delete(
                    f"{BASE_URL}/api/sessions/{session_id}",
                    timeout=TIMEOUT,
                )
            except Exception:
                pass


test_unread_messages()