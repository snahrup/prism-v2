import requests
import uuid

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}


def test_special_characters_in_memory():
    special_value = (
        "This is a test with special characters:\n"
        "Quotes: \"Double\", 'Single'\n"
        "Newlines,\nand Unicode: \u2713 \u2603\n"
        "HTML tags: <div>content</div>\n"
        "SQL injection attempt: '; DROP TABLE; --"
    )
    category = "special_test"
    key = f"test-key-{uuid.uuid4()}"

    memory_id = None

    try:
        # POST /api/memory with special characters in value
        post_payload = {
            "category": category,
            "key": key,
            "value": special_value
        }
        post_response = requests.post(
            f"{BASE_URL}/api/memory",
            json=post_payload,
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        post_response.raise_for_status()
        resp_json = post_response.json()
        assert resp_json.get("ok") is True, f"POST response ok false: {resp_json}"
        # Extract memory ID if provided (usually returned in data or a created ID field)
        memory_id = resp_json.get("data", {}).get("id") or resp_json.get("id")
        # If no ID returned, fetch by key and category to find the stored memory ID

        if not memory_id:
            # GET all memories to find the one with our key and category
            get_response = requests.get(
                f"{BASE_URL}/api/memory",
                headers=HEADERS,
                timeout=TIMEOUT,
            )
            get_response.raise_for_status()
            get_json = get_response.json()
            assert get_json.get("ok") is True, f"GET response ok false: {get_json}"
            results = get_json.get("data", {}).get("results", [])
            # Find matching memory entry
            matched = [m for m in results if m.get("key") == key and m.get("category") == category]
            assert matched, "Stored memory not found in GET results"
            memory_id = matched[0].get("id")
            assert memory_id, "Memory ID not found in matched entry"

        # GET /api/memory verify stored memory appears and matches exactly
        get_response = requests.get(
            f"{BASE_URL}/api/memory",
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        get_response.raise_for_status()
        get_json = get_response.json()
        assert get_json.get("ok") is True, f"GET response ok false: {get_json}"
        results = get_json.get("data", {}).get("results", [])
        # Find our memory
        matched = [m for m in results if m.get("id") == memory_id]
        assert matched, "Memory entry with posted ID not found"
        retrieved = matched[0]
        assert retrieved.get("category") == category, "Category mismatch"
        assert retrieved.get("key") == key, "Key mismatch"
        retrieved_value = retrieved.get("value")
        # The value should match exactly with special characters preserved
        assert retrieved_value == special_value, f"Value mismatch.\nExpected:\n{special_value}\nGot:\n{retrieved_value}"

    finally:
        # Cleanup - delete the created memory if ID is available
        if memory_id:
            try:
                delete_response = requests.delete(
                    f"{BASE_URL}/api/memory/{memory_id}",
                    headers=HEADERS,
                    timeout=TIMEOUT,
                )
                # Delete may return 200 or 204 or {ok:true}
                if delete_response.status_code not in (200, 204):
                    # Try to parse JSON and assert ok:true
                    try:
                        del_json = delete_response.json()
                        assert del_json.get("ok") is True, f"Delete response not ok: {del_json}"
                    except Exception:
                        delete_response.raise_for_status()
            except Exception:
                pass


test_special_characters_in_memory()