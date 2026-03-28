import requests

def test_memory_search_no_results():
    base_url = "http://localhost:3788"
    search_term = "zzzznonexistenttermzzzz"
    url = f"{base_url}/api/memory/search"
    params = {"q": search_term}
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, params=params, timeout=30)
        response.raise_for_status()
        data = response.json()
        assert "ok" in data and data["ok"] is True, "Response ok field is not True"
        assert "data" in data, "Missing data field in response"
        assert "results" in data["data"], "Missing results field in data"
        assert isinstance(data["data"]["results"], list), "Results is not a list"
        assert len(data["data"]["results"]) == 0, "Results is not empty for nonexistent search query"
    except requests.exceptions.RequestException as e:
        assert False, f"HTTP request failed: {e}"
    except ValueError:
        assert False, "Response is not valid JSON"

test_memory_search_no_results()