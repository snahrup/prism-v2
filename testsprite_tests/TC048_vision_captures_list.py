import requests

BASE_URL = "http://localhost:3788"
HEADERS = {
    "Accept": "application/json"
}
TIMEOUT = 30

def test_vision_captures_list():
    # Test without limit parameter
    url = f"{BASE_URL}/api/vision/captures"
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    data = None
    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    assert response.status_code == 200, f"Expected status 200 but got {response.status_code}"
    assert isinstance(data, dict), "Response JSON should be an object"
    # The response should contain the captures list; may be empty
    # There is no explicit PRD schema for response here, so we verify captures key if present and that it is a list
    captures = data.get("captures") or data.get("data") or data.get("results")
    if captures is not None:
        assert isinstance(captures, list), "'captures' field should be a list if present"

    # Test with limit=5 query param
    url_limit = f"{BASE_URL}/api/vision/captures?limit=5"
    try:
        response_limit = requests.get(url_limit, headers=HEADERS, timeout=TIMEOUT)
        response_limit.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request with limit=5 failed: {e}"

    data_limit = None
    try:
        data_limit = response_limit.json()
    except ValueError:
        assert False, "Response with limit=5 is not valid JSON"

    assert response_limit.status_code == 200, f"Expected status 200 but got {response_limit.status_code}"
    captures_limit = data_limit.get("captures") or data_limit.get("data") or data_limit.get("results")
    if captures_limit is not None:
        assert isinstance(captures_limit, list), "'captures' field with limit=5 should be a list if present"
        assert len(captures_limit) <= 5, f"Captures list should contain at most 5 items but has {len(captures_limit)}"

test_vision_captures_list()