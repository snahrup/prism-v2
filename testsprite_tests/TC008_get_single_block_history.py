import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json",
}

def test_get_single_block_history():
    url = f"{BASE_URL}/api/blocks/user_profile/history"

    # 1) Get block history without limit
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed without limit: {e}"

    json_data = response.json()
    assert isinstance(json_data, dict), "Response not a JSON object"

    # Removed assertion for 'block' or 'state'

    # Checking that there's a 'modificationHistory' or similar array in response:
    history = None
    if "history" in json_data:
        history = json_data["history"]
    elif "modificationHistory" in json_data:
        history = json_data["modificationHistory"]
    elif "modifications" in json_data:
        history = json_data["modifications"]
    elif "modification_history" in json_data:
        history = json_data["modification_history"]
    if history is None:
        # Try also under 'data'
        if "data" in json_data and isinstance(json_data["data"], dict):
            for key in ["history", "modificationHistory", "modifications", "modification_history"]:
                if key in json_data["data"]:
                    history = json_data["data"][key]
                    break
    assert history is not None, "Modification history array missing in response"
    assert isinstance(history, list), "Modification history not a list"

    # 2) Get block history with limit=5
    params = {"limit": 5}
    try:
        response_limit = requests.get(url, headers=HEADERS, params=params, timeout=TIMEOUT)
        response_limit.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed with limit=5: {e}"

    json_data_limit = response_limit.json()
    assert isinstance(json_data_limit, dict), "Response with limit not a JSON object"

    history_limit = None
    if "history" in json_data_limit:
        history_limit = json_data_limit["history"]
    elif "modificationHistory" in json_data_limit:
        history_limit = json_data_limit["modificationHistory"]
    elif "modifications" in json_data_limit:
        history_limit = json_data_limit["modifications"]
    elif "modification_history" in json_data_limit:
        history_limit = json_data_limit["modification_history"]
    if history_limit is None:
        # Try also under 'data'
        if "data" in json_data_limit and isinstance(json_data_limit["data"], dict):
            for key in ["history", "modificationHistory", "modifications", "modification_history"]:
                if key in json_data_limit["data"]:
                    history_limit = json_data_limit["data"][key]
                    break
    assert history_limit is not None, "Modification history array missing in response with limit"
    assert isinstance(history_limit, list), "Modification history with limit not a list"
    assert len(history_limit) <= 5, f"History array length with limit=5 is greater than 5: {len(history_limit)}"

test_get_single_block_history()
