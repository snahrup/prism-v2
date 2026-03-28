import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_store_and_retrieve_memory():
    post_url = f"{BASE_URL}/api/memory"
    get_url = f"{BASE_URL}/api/memory"
    headers = {
        "Content-Type": "application/json"
    }
    payload = {
        "category": "fact",
        "key": "test-key-1",
        "value": "test value for retrieval"
    }
    try:
        # POST /api/memory
        post_resp = requests.post(post_url, json=payload, headers=headers, timeout=TIMEOUT)
        assert post_resp.status_code == 200, f"Expected 200, got {post_resp.status_code}"
        post_json = post_resp.json()
        assert post_json.get("ok") is True, f"Expected ok:true in POST response, got {post_json}"

        # GET /api/memory
        get_resp = requests.get(get_url, headers=headers, timeout=TIMEOUT)
        assert get_resp.status_code == 200, f"Expected 200, got {get_resp.status_code}"
        get_json = get_resp.json()
        assert get_json.get("ok") is True, f"Expected ok:true in GET response, got {get_json}"
        data = get_json.get("data")
        assert isinstance(data, dict), "Expected data to be a dict"
        results = data.get("results")
        total = data.get("total")
        assert isinstance(results, list), "Expected results to be a list"
        assert isinstance(total, int), "Expected total to be an int"
        # Verify the stored memory appears in results
        found = False
        for item in results:
            if (
                item.get("category") == payload["category"] and
                item.get("key") == payload["key"] and
                item.get("value") == payload["value"]
            ):
                found = True
                break
        assert found, "Stored memory item not found in GET /api/memory results."
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_store_and_retrieve_memory()