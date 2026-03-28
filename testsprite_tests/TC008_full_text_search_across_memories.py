import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_full_text_search_across_memories():
    search_endpoint = f"{BASE_URL}/api/memory/search"
    query = "project"

    try:
        response = requests.get(search_endpoint, params={"q": query}, timeout=TIMEOUT)
        assert response.status_code == 200, f"Unexpected status code: {response.status_code}"

        json_data = response.json()
        assert "ok" in json_data, "'ok' key missing in response"
        assert json_data["ok"] is True, "Response 'ok' is not True"
        assert "data" in json_data, "'data' key missing in response"

        data = json_data["data"]
        assert isinstance(data, dict) or isinstance(data, list), "'data' should be a dict or list"

        # Check if data contains expected structure of FTS results with relevance metadata
        # We do minimum checks due to lack of strict schema:
        # Expect data to have either a list of results or a dict containing results lists
        results = None
        if isinstance(data, dict):
            # if data has "results" key or similar
            if "results" in data:
                results = data["results"]
            else:
                # fallback: data itself could be list of results or dict keys with result entries
                results = data.get("matches") or data.get("items") or []
        elif isinstance(data, list):
            results = data
        else:
            results = []

        assert isinstance(results, list), "Results should be a list"

        # Each result should contain keys typically for full-text search + relevance, e.g., 'key', 'value', 'score', 'rank' etc.
        if results:
            sample = results[0]
            assert isinstance(sample, dict), "Each search result should be a dictionary"
            # Check at least one relevance or metadata field is present
            has_relevance = any(k in sample for k in ("score", "rank", "relevance", "metadata"))
            # Also expect searchable text fields
            has_text = any(k in sample for k in ("key", "value", "text"))
            assert has_relevance or has_text, "Search result lacks relevance metadata and searchable text fields"

    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_full_text_search_across_memories()