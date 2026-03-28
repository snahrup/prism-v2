import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}


def test_vision_toggle():
    try:
        # Disable vision
        disable_payload = {"enabled": False}
        disable_resp = requests.post(
            f"{BASE_URL}/api/vision/toggle",
            json=disable_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        disable_resp.raise_for_status()
        disable_json = disable_resp.json()
        assert disable_json.get("ok") is True, "Disable response 'ok' should be True"
        # No explicit structure given for disable ack, but assume ok:true means ack

        # Confirm vision disabled by checking status
        status_resp_disabled = requests.get(
            f"{BASE_URL}/api/vision/status", headers=HEADERS, timeout=TIMEOUT
        )
        status_resp_disabled.raise_for_status()
        status_json_disabled = status_resp_disabled.json()
        assert isinstance(
            status_json_disabled, dict
        ), "Status response should be a JSON object"
        # Expect "active" or similar field indicating state
        assert (
            status_json_disabled.get("active") is False
        ), "Vision should be reported as inactive after disable"

        # Re-enable vision
        enable_payload = {"enabled": True}
        enable_resp = requests.post(
            f"{BASE_URL}/api/vision/toggle",
            json=enable_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        enable_resp.raise_for_status()
        enable_json = enable_resp.json()
        assert enable_json.get("ok") is True, "Enable response 'ok' should be True"

        # Confirm vision enabled by checking status
        status_resp_enabled = requests.get(
            f"{BASE_URL}/api/vision/status", headers=HEADERS, timeout=TIMEOUT
        )
        status_resp_enabled.raise_for_status()
        status_json_enabled = status_resp_enabled.json()
        assert isinstance(
            status_json_enabled, dict
        ), "Status response should be a JSON object"
        assert (
            status_json_enabled.get("active") is True
        ), "Vision should be reported as active after enable"

    except requests.exceptions.RequestException as e:
        assert False, f"HTTP request failed: {e}"
    except AssertionError as e:
        assert False, f"Assertion error: {e}"


test_vision_toggle()