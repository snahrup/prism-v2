import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_store_new_memory_entry():
    url = f"{BASE_URL}/api/memory"
    headers = {"Content-Type": "application/json"}
    payload = {
        "category": "test_category",
        "key": "test_key",
        "value": "test_value"
    }
    memory_id = None

    try:
        response = requests.post(url, json=payload, headers=headers, timeout=TIMEOUT)
        assert response.status_code in (200, 201), f"Expected status code 201 or 200, got {response.status_code}"
        json_resp = response.json()
        assert "ok" in json_resp and json_resp["ok"] is True, "Response 'ok' field is not True"
        assert "data" in json_resp, "Response missing 'data' field"
        data = json_resp["data"]
        assert isinstance(data, dict), "Response 'data' is not a dictionary"
        assert "id" in data, "Response 'data' missing 'id'"
        memory_id = data["id"]
        assert memory_id, "Response 'id' is empty or None"
    finally:
        # Cleanup: delete the created memory entry if id was obtained
        if memory_id:
            del_url = f"{BASE_URL}/api/memory/{memory_id}"
            try:
                del_response = requests.delete(del_url, timeout=TIMEOUT)
                # Accept 200 for successful deletion or 404 if already deleted
                assert del_response.status_code in (200, 404), f"Delete returned unexpected status {del_response.status_code}"
                del_json = del_response.json()
                assert "ok" in del_json, "Delete response missing 'ok'"
            except Exception:
                # Log or ignore deletion errors in cleanup
                pass

test_store_new_memory_entry()
