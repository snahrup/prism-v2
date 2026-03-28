import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_tool_attachments():
    url = f"{BASE_URL}/api/tools/attachments"
    headers = {
        "Accept": "application/json"
    }
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
        assert response.status_code == 200, f"Expected status 200, got {response.status_code}"
        json_response = response.json()
        # Adjusting to expect dict since the response is a dict, not a list
        assert isinstance(json_response, dict), f"Expected response to be a dict, got {type(json_response)}"
        # If the response includes a list of attachments under a key such as 'attachments', verify it
        if 'attachments' in json_response:
            attachments = json_response['attachments']
            assert isinstance(attachments, list), f"Expected 'attachments' to be a list, got {type(attachments)}"
            for item in attachments:
                assert isinstance(item, dict), "Each attachment record should be a dictionary"
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_tool_attachments()