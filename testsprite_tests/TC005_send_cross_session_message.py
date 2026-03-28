import requests
import time

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}

def test_send_cross_session_message():
    # Step 1: Register a new session to act as recipient
    session_register_url = f"{BASE_URL}/api/sessions/register"
    session_payload = {
        "name": "test_session_for_message"
    }
    session_id = None
    message_id = None
    try:
        response = requests.post(session_register_url, json=session_payload, timeout=TIMEOUT)
        assert response.status_code == 201, f"Expected 201 Created for session registration, got {response.status_code}"
        json_resp = response.json()
        assert "id" in json_resp, "Session ID missing in registration response"
        session_id = json_resp["id"]

        # Step 2: Send POST to /api/messages with valid payload
        send_message_url = f"{BASE_URL}/api/messages"
        message_payload = {
            "to": session_id,
            "type": "note",
            "body": "Test cross-session message"
        }
        resp_message = requests.post(send_message_url, json=message_payload, timeout=TIMEOUT)
        assert resp_message.status_code == 201, f"Expected 201 Created for sending message, got {resp_message.status_code}"
        message_json = resp_message.json()
        assert "id" in message_json, "Message ID missing in send message response"
        message_id = message_json["id"]

        # Step 3: Verify that the message is stored by retrieving unread messages for the session
        get_unread_url = f"{BASE_URL}/api/messages/unread/{session_id}"
        for _ in range(5):  # retry a few times in case of eventual consistency
            resp_unread = requests.get(get_unread_url, timeout=TIMEOUT)
            if resp_unread.status_code == 200:
                unread_msgs = resp_unread.json()
                if any(msg.get("id") == message_id for msg in unread_msgs):
                    break
            time.sleep(1)
        else:
            assert False, "Sent message not found in unread messages for the session"

    finally:
        # Cleanup - delete the session if created
        if session_id:
            try:
                requests.delete(f"{BASE_URL}/api/sessions/{session_id}", timeout=TIMEOUT)
            except Exception:
                pass

test_send_cross_session_message()
