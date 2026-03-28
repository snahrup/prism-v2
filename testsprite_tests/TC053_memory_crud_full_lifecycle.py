import requests

BASE_URL = "http://localhost:3788"
HEADERS = {"Content-Type": "application/json"}
TIMEOUT = 30

def test_memory_crud_full_lifecycle():
    memory_id = None
    try:
        # Step 1: POST /api/memory to create
        create_payload = {
            "category": "context",
            "key": "lifecycle-test",
            "value": "initial value"
        }
        response = requests.post(f"{BASE_URL}/api/memory", json=create_payload, headers=HEADERS, timeout=TIMEOUT)
        assert response.status_code == 200, f"Create memory failed with status {response.status_code}"
        create_resp = response.json()
        assert create_resp.get("ok") is True, f"Create memory returned not ok: {create_resp}"
        # Extract created id from response data, assume it returns created object or id in data
        # Since format not explicitly stated, check typical keys
        data = create_resp.get("data")
        if data and isinstance(data, dict) and "id" in data:
            memory_id = data["id"]
        else:
            # If cannot find id, fallback to searching by key after creation
            memory_id = None

        # Step 2: GET /api/memory to verify it exists
        response = requests.get(f"{BASE_URL}/api/memory", headers=HEADERS, timeout=TIMEOUT)
        assert response.status_code == 200, f"List memory failed with status {response.status_code}"
        resp_json = response.json()
        assert resp_json.get("ok") is True, f"List memory returned not ok: {resp_json}"
        results = resp_json.get("data", {}).get("results", [])
        # Find the memory by key and value in results
        found_memory = None
        for mem in results:
            if mem.get("category") == "context" and mem.get("key") == "lifecycle-test" and mem.get("value") == "initial value":
                found_memory = mem
                if not memory_id and "id" in mem:
                    memory_id = mem["id"]
                break
        assert found_memory is not None, "Created memory not found in list"

        assert memory_id is not None, "Memory ID not found for cleanup"

        # Step 3: GET /api/memory/search?q=lifecycle to find via search
        params = {"q": "lifecycle"}
        response = requests.get(f"{BASE_URL}/api/memory/search", headers=HEADERS, params=params, timeout=TIMEOUT)
        assert response.status_code == 200, f"Search memory failed with status {response.status_code}"
        resp_json = response.json()
        assert resp_json.get("ok") is True, f"Search memory returned not ok: {resp_json}"
        search_results = resp_json.get("data", {}).get("results", [])
        # At least one result should match the key 'lifecycle-test'
        found_in_search = any(
            mem.get("key") == "lifecycle-test" and mem.get("category") == "context" for mem in search_results
        )
        assert found_in_search, "Created memory not found in search results"

        # Step 4: DELETE /api/memory/:id to remove it
        del_response = requests.delete(f"{BASE_URL}/api/memory/{memory_id}", headers=HEADERS, timeout=TIMEOUT)
        assert del_response.status_code == 200, f"Delete memory failed with status {del_response.status_code}"
        del_resp_json = del_response.json()
        assert del_resp_json.get("ok") is True, f"Delete memory returned not ok: {del_resp_json}"

        # Step 5: GET /api/memory to verify it's gone
        final_response = requests.get(f"{BASE_URL}/api/memory", headers=HEADERS, timeout=TIMEOUT)
        assert final_response.status_code == 200, f"Final list memory failed with status {final_response.status_code}"
        final_resp_json = final_response.json()
        assert final_resp_json.get("ok") is True, f"Final list memory returned not ok: {final_resp_json}"
        final_results = final_resp_json.get("data", {}).get("results", [])
        found_after_delete = any(
            mem.get("id") == memory_id for mem in final_results
        )
        assert not found_after_delete, "Deleted memory still found in list after delete"

    except (requests.RequestException, AssertionError) as e:
        raise AssertionError(f"Test failed: {str(e)}")

test_memory_crud_full_lifecycle()