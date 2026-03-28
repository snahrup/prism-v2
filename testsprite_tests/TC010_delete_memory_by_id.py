import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30


def test_delete_memory_by_id():
    headers = {"Content-Type": "application/json"}
    memory_id = None

    # Create a new memory to get a valid ID for delete test
    try:
        post_payload = {
            "category": "test_category",
            "key": "test_key_delete",
            "value": "test_value_for_deletion"
        }
        create_resp = requests.post(f"{BASE_URL}/api/memory", json=post_payload, headers=headers, timeout=TIMEOUT)
        assert create_resp.status_code == 201, f"Expected 201 Created but got {create_resp.status_code}"
        create_resp_json = create_resp.json()
        assert create_resp_json.get("ok") is True, f"Create memory response 'ok' field is not True: {create_resp_json}"
        data = create_resp_json.get("data")
        assert data and "id" in data, "Response data missing 'id'"
        memory_id = str(data["id"])

        # DELETE with valid memory ID
        del_resp = requests.delete(f"{BASE_URL}/api/memory/{memory_id}", timeout=TIMEOUT)
        assert del_resp.status_code == 200, f"Expected 200 OK on delete but got {del_resp.status_code}"
        del_resp_json = del_resp.json()
        assert del_resp_json.get("ok") is True, f"Delete memory response 'ok' field is not True: {del_resp_json}"

        # Confirm deletion: GET memory by ID should likely fail (not specified in PRD, skip GET check)

        # DELETE with invalid memory ID (e.g., 'invalid-id-xyz')
        invalid_id = "invalid-id-xyz"
        invalid_del_resp = requests.delete(f"{BASE_URL}/api/memory/{invalid_id}", timeout=TIMEOUT)
        assert invalid_del_resp.status_code == 404, f"Expected 404 Not Found for invalid delete but got {invalid_del_resp.status_code}"
        invalid_del_resp_json = invalid_del_resp.json()
        assert invalid_del_resp_json.get("ok") is False, f"Invalid delete response 'ok' field should be False: {invalid_del_resp_json}"

    finally:
        # Cleanup in case memory was not deleted
        if memory_id:
            try:
                requests.delete(f"{BASE_URL}/api/memory/{memory_id}", timeout=TIMEOUT)
            except Exception:
                pass


test_delete_memory_by_id()