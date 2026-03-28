import requests

def test_vision_status():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/vision/status"
    headers = {
        "Accept": "application/json"
    }

    try:
        response = requests.get(url, headers=headers, timeout=30)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    # Validate response structure
    # Expecting something like: { active: true/false, lastCapture: {...} }
    # active should be boolean or a string 'active'/'inactive', check accordingly
    assert isinstance(data, dict), "Response JSON is not an object"

    # The description says response contains vision agent status (active/inactive) and last capture info
    # So check keys accordingly
    assert ("active" in data) or ("status" in data), "Response missing 'active' or 'status' key"
    if "active" in data:
        assert isinstance(data["active"], bool), "'active' field is not boolean"
    else:
        # fallback to check if status is string with value active/inactive
        assert data["status"] in ["active", "inactive"], "'status' field must be 'active' or 'inactive'"

    assert "lastCapture" in data, "Response missing 'lastCapture' key"

    # lastCapture can be None if no capture happened, or an object with capture info
    last_capture = data["lastCapture"]
    assert (last_capture is None) or isinstance(last_capture, dict), "'lastCapture' should be dict or None"

    # Optionally, if lastCapture is dict, check some expected fields if any (not specified)
    if isinstance(last_capture, dict):
        # Common fields might include 'timestamp', 'image', 'ocrText', etc.
        # We'll check presence of at least one key to confirm it's not an empty dict
        assert len(last_capture) > 0, "'lastCapture' object is empty"

test_vision_status()