import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30


def test_lookup_nonexistent_session_name():
    url = f"{BASE_URL}/api/sessions/by-name/zzz-nonexistent-animal"
    headers = {
        "Accept": "application/json",
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    # Acceptable: 404 status or a JSON with ok: false
    if response.status_code == 404:
        # Expected 404 found
        return
    else:
        # For other statuses, try to parse JSON and check ok:false
        try:
            body = response.json()
        except ValueError:
            assert False, f"Response not JSON with status {response.status_code}"

        assert isinstance(body, dict), "Response body is not a JSON object"
        assert body.get("ok") is False, "Expected ok:false in response body for nonexistent session name"
        assert response.status_code in (400, 404), (
            f"Expected status 404 or 400, got {response.status_code}"
        )


test_lookup_nonexistent_session_name()