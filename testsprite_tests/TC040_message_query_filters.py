import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    'Content-Type': 'application/json'
}


def test_message_query_filters():
    alert_msg_id = None
    info_msg_id = None
    try:
        # POST a message with type: 'alert'
        alert_payload = {
            "content": "Test alert message",
            "type": "alert"
        }
        alert_resp = requests.post(
            f"{BASE_URL}/api/messages",
            json=alert_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert alert_resp.status_code == 200, f"Expected 200, got {alert_resp.status_code}"
        alert_resp_json = alert_resp.json()
        assert alert_resp_json.get("ok") is True, "Alert message POST response 'ok' is not True"
        alert_msg_id = alert_resp_json.get("data", {}).get("id")
        assert alert_msg_id is not None, "Alert message 'id' not returned"

        # POST another message with type: 'info'
        info_payload = {
            "content": "Test info message",
            "type": "info"
        }
        info_resp = requests.post(
            f"{BASE_URL}/api/messages",
            json=info_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert info_resp.status_code == 200, f"Expected 200, got {info_resp.status_code}"
        info_resp_json = info_resp.json()
        assert info_resp_json.get("ok") is True, "Info message POST response 'ok' is not True"
        info_msg_id = info_resp_json.get("data", {}).get("id")
        assert info_msg_id is not None, "Info message 'id' not returned"

        # GET /api/messages?type=alert - verify only alert messages returned
        get_alert_resp = requests.get(
            f"{BASE_URL}/api/messages",
            params={"type": "alert"},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert get_alert_resp.status_code == 200, f"Expected 200, got {get_alert_resp.status_code}"
        get_alert_json = get_alert_resp.json()
        assert get_alert_json.get("ok") is True, "GET messages by type=alert 'ok' is not True"
        data = get_alert_json.get("data")
        if isinstance(data, dict):
            messages = data.get("messages") or data.get("results") or []
        elif isinstance(data, list):
            messages = data
        else:
            messages = []
        assert isinstance(messages, list), "Messages response is not a list"
        # Assert all messages returned are of type 'alert'
        for msg in messages:
            assert msg.get("type") == "alert", f"Non-alert message returned: {msg}"

        # GET /api/messages?limit=1 - verify only 1 message returned
        get_limit_resp = requests.get(
            f"{BASE_URL}/api/messages",
            params={"limit": 1},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        assert get_limit_resp.status_code == 200, f"Expected 200, got {get_limit_resp.status_code}"
        get_limit_json = get_limit_resp.json()
        assert get_limit_json.get("ok") is True, "GET messages with limit=1 'ok' is not True"
        data_limit = get_limit_json.get("data")
        if isinstance(data_limit, dict):
            limited_messages = data_limit.get("messages") or data_limit.get("results") or []
        elif isinstance(data_limit, list):
            limited_messages = data_limit
        else:
            limited_messages = []
        assert isinstance(limited_messages, list), "Limited messages response is not a list"
        assert len(limited_messages) == 1, f"Expected exactly 1 message, got {len(limited_messages)}"

    finally:
        # Cleanup: delete created messages if the API supports DELETE for messages, else ignore
        # Assuming DELETE /api/messages/:id is supported per typical REST patterns
        if alert_msg_id:
            try:
                requests.delete(f"{BASE_URL}/api/messages/{alert_msg_id}", timeout=TIMEOUT)
            except Exception:
                pass
        if info_msg_id:
            try:
                requests.delete(f"{BASE_URL}/api/messages/{info_msg_id}", timeout=TIMEOUT)
            except Exception:
                pass

test_message_query_filters()
