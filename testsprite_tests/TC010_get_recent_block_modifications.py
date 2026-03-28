import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json"
}

def test_get_recent_block_modifications():
    url = f"{BASE_URL}/api/blocks/modifications"
    
    # Test without limit param
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        response.raise_for_status()
        json_data = response.json()
        
        assert isinstance(json_data, dict), "Response is not a JSON object"
        # Assuming response contains a list/array of modifications directly or in a data field (no schema provided)
        # But from description, expect a list
        modifications = None
        if 'ok' in json_data:
            assert json_data['ok'] is True, f"API returned ok:false with error: {json_data.get('error')}"
        
        # Try to find modifications array in response
        if 'data' in json_data:
            if isinstance(json_data['data'], list):
                modifications = json_data['data']
            elif isinstance(json_data['data'], dict):
                # Possibly inside data
                for v in json_data['data'].values():
                    if isinstance(v, list):
                        modifications = v
                        break
        if modifications is None:
            # fallback to direct list if response is list
            if isinstance(json_data, list):
                modifications = json_data
            else:
                # We will try if entire json_data has length > 0 (some other keys)
                raise AssertionError("No array of modifications found in response")
        
        assert isinstance(modifications, list), "Modifications is not a list"
        # No length check when no limit param is provided (can be any length)
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"
    
    # Test with ?limit=10 param
    params = {"limit": 10}
    try:
        response = requests.get(url, headers=HEADERS, params=params, timeout=TIMEOUT)
        response.raise_for_status()
        json_data = response.json()
        
        assert isinstance(json_data, dict), "Response is not a JSON object"
        if 'ok' in json_data:
            assert json_data['ok'] is True, f"API returned ok:false with error: {json_data.get('error')}"
        
        modifications = None
        if 'data' in json_data:
            if isinstance(json_data['data'], list):
                modifications = json_data['data']
            elif isinstance(json_data['data'], dict):
                for v in json_data['data'].values():
                    if isinstance(v, list):
                        modifications = v
                        break
        if modifications is None:
            if isinstance(json_data, list):
                modifications = json_data
            else:
                raise AssertionError("No array of modifications found in response")
        
        assert isinstance(modifications, list), "Modifications is not a list"
        assert len(modifications) <= 10, f"Number of modifications exceeds limit: {len(modifications)} > 10"
    except requests.RequestException as e:
        assert False, f"Request with limit=10 failed: {e}"

test_get_recent_block_modifications()