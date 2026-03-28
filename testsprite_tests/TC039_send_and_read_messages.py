import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_send_and_read_messages():
    session_id = None
    headers = {"Content-Type": "application/json"}

    try:
        # Register a session via POST /api/sessions/register
        register_payload = {
            "project": "test-project",
            "pid": 12345
        }
        reg_resp = requests.post(f"{BASE_URL}/api/sessions/register", json=register_payload, headers=headers, timeout=TIMEOUT)
        assert reg_resp.status_code == 200, f"Unexpected status code from session register: {reg_resp.status_code}"
        reg_json = reg_resp.json()
        assert reg_json.get("ok") is True, f"Session register returned not ok: {reg_json}"
        data = reg_json.get("data")
        assert data and "sessionId" in data, f"Missing sessionId in register response: {reg_json}"
        session_id = data["sessionId"]

        # POST /api/messages with content and fromSession
        message_payload = {
            "content": "hello from test",
            "type": "info",
            "fromSession": session_id
        }
        post_msg_resp = requests.post(f"{BASE_URL}/api/messages", json=message_payload, headers=headers, timeout=TIMEOUT)
        assert post_msg_resp.status_code == 200, f"Unexpected status code from posting message: {post_msg_resp.status_code}"
        post_msg_json = post_msg_resp.json()
        assert post_msg_json.get("ok") is True, f"Posting message returned not ok: {post_msg_json}"

        # GET /api/messages - verify sent message appears in the list
        get_msg_resp = requests.get(f"{BASE_URL}/api/messages", headers=headers, timeout=TIMEOUT)
        assert get_msg_resp.status_code == 200, f"Unexpected status code from getting messages: {get_msg_resp.status_code}"
        get_msg_json = get_msg_resp.json()
        assert get_msg_json.get("ok") is True, f"Getting messages returned not ok: {get_msg_json}"
        messages = get_msg_json.get("data")
        assert isinstance(messages, list), f"Messages data is not a list: {get_msg_json}"

        # Verify the sent message appears in the list with correct content, type, and fromSession
        found_message = False
        for msg in messages:
            if (msg.get("content") == "hello from test" and
                msg.get("type") == "info" and
                msg.get("fromSession") == session_id):
                found_message = True
                break
        assert found_message, "Sent message not found in message list"

    finally:
        # Cleanup: delete the session to avoid leftover
        if session_id:
            try:
                del_resp = requests.delete(f"{BASE_URL}/api/sessions/{session_id}", timeout=TIMEOUT)
                # Not asserting on delete but printing if error
                if del_resp.status_code != 200:
                    print(f"Warning: failed to delete session {session_id}, status: {del_resp.status_code}")
            except Exception as e:
                print(f"Warning: exception during cleanup deleting session {session_id}: {e}")

test_send_and_read_messages()