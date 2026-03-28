import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_memory_context_aggregation():
    url = f"{BASE_URL}/api/memory/context"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    # The description says response returns aggregated context as markdown-formatted text or structured data.
    # Validate data presence and type.
    # Accept either a string (markdown text) or a structured dict/list content

    assert data is not None, "Response JSON is empty or null"

    if isinstance(data, dict):
        # If dict, must contain some field(s) with aggregated context
        # The schema is unspecified, so at least check non-empty dictionary or presence of expected keys
        # We'll accept if there's a key named 'context', 'markdown', or 'data' with non-empty content
        possible_keys = ['context', 'markdown', 'data', 'aggregated', 'content']
        content_found = False
        for key in possible_keys:
            if key in data and data[key]:
                content_found = True
                # Validate if it is string or structured
                val = data[key]
                assert isinstance(val, (str, dict, list)), f"Value of '{key}' must be str or structured data"
                if isinstance(val, str):
                    assert len(val.strip()) > 0, f"String content for key '{key}' is empty"
                break
        assert content_found, "Response JSON does not contain expected aggregated context keys"
    elif isinstance(data, str):
        # If directly a string, verify non-empty
        assert len(data.strip()) > 0, "Response is empty string"
    else:
        # Could be list or other type - accept if non-empty
        assert isinstance(data, (list, str, dict)), "Response is neither dict, list, nor string"
        if isinstance(data, list):
            assert len(data) > 0, "Response list is empty"

test_memory_context_aggregation()