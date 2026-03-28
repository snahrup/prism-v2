import requests

def test_store_memory_missing_fields():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/memory"
    headers = {
        "Content-Type": "application/json"
    }
    payload = {
        "category": "fact"
        # intentionally missing 'key' and 'value'
    }

    try:
        response = requests.post(url, json=payload, headers=headers, timeout=30)
    except requests.RequestException as e:
        assert False, f"Request to POST /api/memory failed with exception: {e}"

    # Assert that the response status is NOT 500 and returns a validation error
    # Typical validation error would be 400 Bad Request
    assert response.status_code != 500, f"Server returned 500 error on missing fields payload: {response.text}"

    # Expecting a client error due to validation, check for 4xx status code
    assert 400 <= response.status_code < 500, f"Expected 4xx client error, got {response.status_code}"

    # Validate response content indicates a validation error
    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    # Should not be ok:true (success)
    assert not data.get("ok", True), "API returned ok:true for invalid payload"

    # Check for presence of an error or validation message
    err = data.get("error") or data.get("message") or data.get("errors")
    assert err, "Response missing error or validation message for missing required fields"

test_store_memory_missing_fields()