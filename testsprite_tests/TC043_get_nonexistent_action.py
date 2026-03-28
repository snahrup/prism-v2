import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30


def test_get_nonexistent_action():
    url = f"{BASE_URL}/api/actions/nonexistent-id"
    try:
        response = requests.get(url, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request to {url} failed with exception: {e}"

    # Accept either 404 status or 200 with {ok: false} in JSON body
    if response.status_code == 404:
        # Typical 404 error response
        try:
            data = response.json()
        except ValueError:
            data = None
        if data is not None:
            # If JSON present, should have ok:false
            assert data.get("ok") is False, f"Expected ok:false in response JSON on 404, got: {data}"
    else:
        # Status code not 404, expect JSON with ok:false
        assert response.status_code == 200, f"Expected status 200 or 404, got {response.status_code}"
        try:
            data = response.json()
        except ValueError as e:
            assert False, f"Response is not valid JSON: {e}"
        assert data.get("ok") is False, f"Expected ok:false in response, got: {data}"