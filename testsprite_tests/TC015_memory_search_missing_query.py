import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_memory_search_missing_query():
    url = f"{BASE_URL}/api/memory/search"
    try:
        response = requests.get(url, timeout=TIMEOUT)
        # It should not crash the server, so status should be 200 or a client error like 400
        assert response.status_code in (200, 400), f"Unexpected status code: {response.status_code}"
        json_data = response.json()
        # If ok field exists, verify it's False or True but results empty in success case
        if isinstance(json_data, dict):
            if 'ok' in json_data:
                # Accept either error (ok==False) or ok==True but empty results
                if json_data.get('ok') is True:
                    # Accept empty results or empty list in data.results or similar structure
                    data = json_data.get('data', {})
                    results = data.get('results')
                    # If results present, must be empty list probably
                    if results is not None:
                        assert isinstance(results, list), "Expected results to be a list"
                        assert len(results) == 0, "Expected empty results list for missing query"
                else:
                    # ok is False, error expected
                    assert 'error' in json_data or 'message' in json_data, "Expected error message in response"
            else:
                # No 'ok' field, fallback: expect results to be empty or error field present
                if 'results' in json_data:
                    results = json_data['results']
                    assert isinstance(results, list), "Expected results to be a list"
                    assert len(results) == 0, "Expected empty results list for missing query"
                else:
                    # Possibly error structure
                    assert 'error' in json_data or 'message' in json_data, "Expected error or empty results"
        else:
            assert False, "Response JSON structure unexpected"
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_memory_search_missing_query()