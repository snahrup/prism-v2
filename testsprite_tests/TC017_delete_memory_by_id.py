import requests

BASE_URL = "http://localhost:3788"
HEADERS = {
    "Content-Type": "application/json",
}
TIMEOUT = 30

def test_delete_memory_by_id():
    memory_id = None
    try:
        # Step 1: Create memory
        create_payload = {
            "category": "fact",
            "key": "delete-me",
            "value": "to be deleted"
        }
        response_post = requests.post(f"{BASE_URL}/api/memory", json=create_payload, headers=HEADERS, timeout=TIMEOUT)
        assert response_post.status_code == 200, f"POST /api/memory returned status {response_post.status_code}"
        post_json = response_post.json()
        assert post_json.get("ok") is True, f"POST /api/memory response ok not True: {post_json}"

        data = post_json.get("data")
        assert data is not None, "POST /api/memory response missing 'data'"
        memory_id = data.get("id")
        assert memory_id is not None, "POST /api/memory response missing 'id'"

        # Step 2: Delete the memory by ID
        response_delete = requests.delete(f"{BASE_URL}/api/memory/{memory_id}", headers=HEADERS, timeout=TIMEOUT)
        assert response_delete.status_code == 200, f"DELETE /api/memory/{memory_id} returned status {response_delete.status_code}"

        # Step 3: Verify deletion - GET /api/memory and check the deleted memory no longer appears
        response_get = requests.get(f"{BASE_URL}/api/memory", headers=HEADERS, timeout=TIMEOUT)
        assert response_get.status_code == 200, f"GET /api/memory returned status {response_get.status_code}"
        get_json = response_get.json()
        assert get_json.get("ok") is True, f"GET /api/memory response ok not True: {get_json}"
        data_results = get_json.get("data", {}).get("results", [])
        # Confirm the deleted id is not in any of the returned memories
        ids = {item.get("id") for item in data_results if item.get("id") is not None}
        assert memory_id not in ids, f"Deleted memory id {memory_id} still found in memory list"
    finally:
        # Cleanup: If memory was created but still exists, try to delete it to keep state clean
        if memory_id is not None:
            try:
                requests.delete(f"{BASE_URL}/api/memory/{memory_id}", headers=HEADERS, timeout=5)
            except Exception:
                pass

test_delete_memory_by_id()