import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_list_recent_memories_with_optional_category_filter():
    # Test GET /api/memory without category filter
    url = f"{BASE_URL}/api/memory"
    try:
        response = requests.get(url, timeout=TIMEOUT)
        response.raise_for_status()
        json_resp = response.json()
        assert isinstance(json_resp, dict), "Response is not a dict containing memories"
        assert "memories" in json_resp and isinstance(json_resp["memories"], list), "Response dict does not contain a list of memories under 'memories' key"
        memories = json_resp["memories"]
    except requests.RequestException as e:
        assert False, f"GET /api/memory failed: {e}"

    # If no memories are present, skip filtered test
    if not memories:
        return

    # Extract categories from memories to use a valid filter if possible
    categories = set()
    for mem in memories:
        if isinstance(mem, dict) and "category" in mem:
            categories.add(mem["category"])
    if not categories:
        return

    # Test GET /api/memory with a valid category filter
    category = next(iter(categories))
    params = {"category": category}
    try:
        response = requests.get(url, params=params, timeout=TIMEOUT)
        response.raise_for_status()
        json_resp = response.json()
        assert isinstance(json_resp, dict), "Filtered response is not a dict containing memories"
        assert "memories" in json_resp and isinstance(json_resp["memories"], list), "Filtered response dict does not contain a list of memories under 'memories' key"
        filtered_memories = json_resp["memories"]
        # Verify all returned memories have the filtered category
        for mem in filtered_memories:
            assert isinstance(mem, dict), "Memory entry is not a dict"
            assert mem.get("category") == category, f"Memory category {mem.get('category')} does not match filter {category}"
    except requests.RequestException as e:
        assert False, f"GET /api/memory with category filter failed: {e}"

test_list_recent_memories_with_optional_category_filter()
