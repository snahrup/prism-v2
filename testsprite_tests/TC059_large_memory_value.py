import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}

def test_large_memory_value():
    url_memory = f"{BASE_URL}/api/memory"
    large_value = "a" * 10_000
    payload = {
        "category": "fact",
        "key": "large-memory-test-key",
        "value": large_value
    }
    memory_id = None

    try:
        # POST /api/memory with large value
        post_resp = requests.post(url_memory, json=payload, headers=HEADERS, timeout=TIMEOUT)
        assert post_resp.status_code == 200, f"POST /api/memory expected 200 but got {post_resp.status_code}"
        post_data = post_resp.json()
        assert post_data.get("ok") is True, f"POST response 'ok' field is not True: {post_data}"
        # Assume the response includes ID of the stored memory (if provided)
        if "data" in post_data and "id" in post_data["data"]:
            memory_id = post_data["data"]["id"]

        # GET /api/memory to verify stored value
        get_resp = requests.get(url_memory, headers=HEADERS, timeout=TIMEOUT)
        assert get_resp.status_code == 200, f"GET /api/memory expected 200 but got {get_resp.status_code}"
        get_data = get_resp.json()
        assert get_data.get("ok") is True, f"GET response 'ok' field is not True: {get_data}"
        results = get_data.get("data", {}).get("results", [])
        # Find the stored memory by key
        matched = [item for item in results if item.get("key") == "large-memory-test-key"]
        assert len(matched) == 1, f"Stored memory with key not found or multiple found: {matched}"
        returned_value = matched[0].get("value")
        assert returned_value == large_value, "Returned value length or content mismatch: expected 10000 chars exactly"

    finally:
        # Cleanup: delete the created memory entry if ID was available
        if memory_id is not None:
            del_resp = requests.delete(f"{url_memory}/{memory_id}", headers=HEADERS, timeout=TIMEOUT)
            # It's acceptable if delete fails but let's assert success
            assert del_resp.status_code == 200 or del_resp.status_code == 204, f"Cleanup delete failed with status {del_resp.status_code}"

test_large_memory_value()