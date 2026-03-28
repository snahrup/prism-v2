import requests
import time

BASE_URL = "http://localhost:3788"
HEADERS = {"Content-Type": "application/json"}
TIMEOUT = 30

def test_memory_full_text_search():
    memory_id = None
    try:
        # Step 1: POST /api/memory with specified payload
        post_payload = {
            "category": "fact",
            "key": "search-test",
            "value": "the quick brown fox jumps over the lazy dog"
        }
        post_resp = requests.post(f"{BASE_URL}/api/memory", json=post_payload, headers=HEADERS, timeout=TIMEOUT)
        assert post_resp.status_code == 200, f"Expected status 200, got {post_resp.status_code}"
        post_json = post_resp.json()
        assert post_json.get("ok"), f"POST /api/memory failed: {post_json}"
        # Try to extract ID if returned
        # It may be under data or directly returned. Defensive:
        if "data" in post_json and isinstance(post_json["data"], dict):
            memory_id = post_json["data"].get("id")
        elif "id" in post_json:
            memory_id = post_json.get("id")
        
        # Allow small delay for indexing/search to become consistent
        time.sleep(1)

        # Step 2: GET /api/memory/search?q=brown+fox
        search_resp = requests.get(f"{BASE_URL}/api/memory/search", params={"q": "brown fox"}, headers=HEADERS, timeout=TIMEOUT)
        assert search_resp.status_code == 200, f"Expected status 200, got {search_resp.status_code}"
        search_json = search_resp.json()
        assert search_json.get("ok"), f"GET /api/memory/search failed: {search_json}"
        results = search_json.get("data", {}).get("results", [])
        assert isinstance(results, list), "search results is not a list"

        # Verify the previously stored memory is found in search results by matching key and value exactly
        found = False
        for entry in results:
            if (
                entry.get("category") == "fact" and
                entry.get("key") == "search-test" and
                entry.get("value") == "the quick brown fox jumps over the lazy dog"
            ):
                found = True
                break
        assert found, "Stored memory not found in search results"
    finally:
        # Clean up: delete the posted memory if ID is known
        if memory_id:
            try:
                del_resp = requests.delete(f"{BASE_URL}/api/memory/{memory_id}", headers=HEADERS, timeout=TIMEOUT)
                # We don't assert here as the resource might be already deleted or expired
            except Exception:
                pass

test_memory_full_text_search()