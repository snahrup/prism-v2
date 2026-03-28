import requests

def test_404_for_unknown_routes():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/nonexistent"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=30)
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    assert response.status_code == 404, f"Expected status 404, got {response.status_code}"

    try:
        json_body = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    assert isinstance(json_body, dict), f"Response JSON is not a dict: {json_body}"
    assert json_body.get("ok") is False, f"Expected 'ok' to be False, got {json_body.get('ok')}"
    assert json_body.get("error") == f"Route not found: GET /api/nonexistent", f"Expected error message 'Route not found: GET /api/nonexistent', got {json_body.get('error')}"

test_404_for_unknown_routes()