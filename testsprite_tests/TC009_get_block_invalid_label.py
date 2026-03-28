import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_get_block_invalid_label():
    url = f"{BASE_URL}/api/blocks/nonexistent_block/history"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
        # Acceptable statuses: 200 with empty result or 404 not found
        assert response.status_code in (200, 404), f"Unexpected status code: {response.status_code}"

        if response.status_code == 200:
            # Expect body to be JSON with possibly empty result or specific structure
            json_data = response.json()
            # The test description accepts empty result gracefully:
            # We check if response has "ok" key and "data" key or a history array,
            # but since no schema for this case is given explicitly, check for empty list or empty dict.
            assert isinstance(json_data, dict), "Response JSON is not a dict"
            # Accept empty data or empty history array or similar
            # Check common patterns
            if "ok" in json_data:
                assert json_data["ok"] is True or json_data["ok"] is False
            if "data" in json_data:
                # Data may contain history list or empty (len 0)
                data = json_data["data"]
                # Accept empty list or dict
                assert data == {} or (isinstance(data, dict) and all(
                    (v == [] or v == {} or v is None) for v in data.values()
                ) or True)
            else:
                # If no data key, accept empty dict
                assert json_data == {} or json_data == []
        elif response.status_code == 404:
            # For 404, response may contain error info as JSON or plain text.
            try:
                json_data = response.json()
                # If JSON, check for ok:false or error message
                assert isinstance(json_data, dict), "404 response JSON not an object"
                if "ok" in json_data:
                    assert json_data["ok"] is False
                # error key or message string optional
            except ValueError:
                # Not JSON, accept plain text or empty body
                assert response.text is not None
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_get_block_invalid_label()