import requests
import time

BASE_URL = "http://localhost:3788"
HEADERS = {"Content-Type": "application/json"}
TIMEOUT = 30

def test_get_unread_messages_for_session():
    session_id = None
    message_id = None
    try:
        # Step 1: Register a new session to get a valid session ID
        session_payload = {
            "animal_name": "test_animal_for_unread_messages",
            "metadata": {"source": "test_get_unread_messages_for_session"}
        }
        resp = requests.post(
            f"{BASE_URL}/api/sessions/register",
            json=session_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp.status_code == 201, f"Expected 201 Created from session register, got {resp.status_code}"
        json_resp = resp.json()
        session_data = json_resp.get("data") or json_resp
        assert session_data and "id" in session_data, "Session register response missing id"
        session_id = session_data["id"]

        # Step 2: Send a new unread message to this session
        message_payload = {
            "to": session_id,
            "type": "note",
            "body": "Test unread message"
        }
        resp = requests.post(
            f"{BASE_URL}/api/messages",
            json=message_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert resp.status_code == 201, f"Expected 201 Created from sending message, got {resp.status_code}"
        json_resp = resp.json()
        message_data = json_resp.get("data") or json_resp
        assert message_data and "id" in message_data, "Message send response missing id"
        message_id = message_data["id"]

        # Step 3: Get unread messages for the session and verify new message is included
        # We retry a few times to allow message to be registered as unread
        found_message = False
        for attempt in range(5):
            resp = requests.get(
                f"{BASE_URL}/api/messages/unread/{session_id}",
                headers=HEADERS,
                timeout=TIMEOUT,
            )
            assert resp.status_code == 200, f"Expected 200 OK from unread messages, got {resp.status_code}"
            json_resp = resp.json()
            data = json_resp.get("data") or json_resp
            assert isinstance(data, dict), "Unread messages data should be dict"
            messages = data.get("messages")
            if messages and any(msg.get("id") == message_id for msg in messages):
                found_message = True
                break
            time.sleep(1)

        assert found_message, "Newly sent message not found in unread messages for the session"

    finally:
        # Clean up: End the session
        if session_id is not None:
            try:
                resp = requests.delete(
                    f"{BASE_URL}/api/sessions/{session_id}", headers=HEADERS, timeout=TIMEOUT
                )
                # 200 OK expected or some success status, but not strictly asserted here
            except Exception:
                pass


test_get_unread_messages_for_session()
