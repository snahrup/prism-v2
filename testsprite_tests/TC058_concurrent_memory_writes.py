import requests
import concurrent.futures

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {"Content-Type": "application/json"}

def test_concurrent_memory_writes():
    memory_endpoint = f"{BASE_URL}/api/memory"
    entries = [
        {"category": "test_category", "key": "concurrent-key-1", "value": "test value 1"},
        {"category": "test_category", "key": "concurrent-key-2", "value": "test value 2"},
        {"category": "test_category", "key": "concurrent-key-3", "value": "test value 3"},
        {"category": "test_category", "key": "concurrent-key-4", "value": "test value 4"},
        {"category": "test_category", "key": "concurrent-key-5", "value": "test value 5"},
    ]

    # Function to post a single memory entry
    def post_memory(entry):
        try:
            response = requests.post(memory_endpoint, json=entry, headers=HEADERS, timeout=TIMEOUT)
            response.raise_for_status()
            data = response.json()
            assert data.get("ok") is True, f"POST response not ok: {data}"
            return entry['key']
        except (requests.RequestException, AssertionError) as e:
            return e

    # Send 5 parallel POST requests
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
        futures = [executor.submit(post_memory, entry) for entry in entries]
        results = [future.result() for future in futures]

    # Assert all are successful and keys returned
    for result in results:
        assert isinstance(result, str), f"POST failed with error: {result}"

    # GET /api/memory and verify all keys exist
    try:
        get_resp = requests.get(memory_endpoint, headers=HEADERS, timeout=TIMEOUT)
        get_resp.raise_for_status()
        get_data = get_resp.json()
        assert get_data.get("ok") is True, f"GET /api/memory not ok: {get_data}"
        results_list = get_data.get("data", {}).get("results", [])
        stored_keys = set(item.get("key") for item in results_list)
        for entry in entries:
            assert entry["key"] in stored_keys, f"Memory key {entry['key']} not found in stored memory."
    except (requests.RequestException, AssertionError) as e:
        assert False, f"GET /api/memory failed verification: {e}"

test_concurrent_memory_writes()