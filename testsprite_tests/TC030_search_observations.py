import requests

def test_search_observations():
    base_url = "http://localhost:3788"
    timeout = 30
    search_term = "bootstrap"
    url = f"{base_url}/api/observations/search"
    params = {"q": search_term}
    headers = {
        "Accept": "application/json"
    }

    try:
        response = requests.get(url, params=params, headers=headers, timeout=timeout)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    json_data = response.json()

    # Basic validation for success key and data presence
    assert isinstance(json_data, dict), "Response is not a valid JSON object"
    # The schema is not explicitly given, but expect either {ok: true/false, data: [...]}
    # We'll check for presence of observations array in response content.
    # Because the PRD doesn't specify exact response schema for search, we check for likely keys.
    # We expect response to contain some indication of results matching "bootstrap"
    
    # Acceptable keys: either {'ok': True, 'data': [...] } or similar
    # Try to find the list of observations in any common key.
    
    # Attempt to extract observations list from known patterns:
    observations = None
    if 'data' in json_data and isinstance(json_data['data'], list):
        observations = json_data['data']
    elif 'results' in json_data and isinstance(json_data['results'], list):
        observations = json_data['results']
    elif isinstance(json_data, list):
        observations = json_data
    else:
        # Try to find a list within the json_data values that looks like observations
        for v in json_data.values():
            if isinstance(v, list):
                observations = v
                break

    assert observations is not None, "No observations list found in response"

    # Confirm each observation has fields commonly expected: agentId, type, summary, timestamp or text containing search term
    # Since this is a search by text, we expect that the search term occurs in one or more text fields such as summary or text
    contains_term = False
    for obs in observations:
        assert isinstance(obs, dict), "Observation is not an object"
        found_text = False
        # Check summary or any text-like field for the search term
        for field in ['summary', 'text', 'content']:
            val = obs.get(field)
            if isinstance(val, str) and search_term.lower() in val.lower():
                found_text = True
                contains_term = True
                break
        # Also assert that observation has at least agentId, type, and timestamp for validity
        assert 'agentId' in obs, "Observation missing 'agentId'"
        assert 'type' in obs, "Observation missing 'type'"
        assert 'timestamp' in obs, "Observation missing 'timestamp'"
        # Not mandatory it includes search term in every observation, so no assert here

    assert contains_term, f"No observation contains the search term '{search_term}'"

test_search_observations()