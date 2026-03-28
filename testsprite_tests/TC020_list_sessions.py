import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Accept": "application/json"
}

def test_list_sessions():
    url = f"{BASE_URL}/api/sessions"
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

    assert response.status_code == 200, f"Unexpected status code: {response.status_code}"
    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    # The response is expected to be a list of sessions, or an object containing such a list
    # Since the PRD does not specify response schema exactly for /api/sessions,
    # We will consider the response body is a list or have data key with list
    sessions = None
    if isinstance(data, list):
        sessions = data
    elif isinstance(data, dict):
        # Look for sessions list inside keys like 'data' or directly inside the dict
        if "data" in data and isinstance(data["data"], list):
            sessions = data["data"]
        elif "sessions" in data and isinstance(data["sessions"], list):
            sessions = data["sessions"]
        else:
            # Try values that could be lists which might represent sessions
            for value in data.values():
                if isinstance(value, list):
                    sessions = value
                    break
    if sessions is None:
        assert False, "Response JSON does not contain a list of sessions"

    assert isinstance(sessions, list), "Sessions data is not a list"

    # Validate each session has required fields: an ID, status, and timestamps.
    for session in sessions:
        assert isinstance(session, dict), f"Session item is not a dict: {session}"
        # ID: Accept keys like 'id', 'sessionId', or 'ID'
        id_found = any(k in session for k in ['id', 'sessionId', 'ID'])
        assert id_found, f"Session missing ID field: {session}"

        # Status: check for a key named 'status'
        assert 'status' in session, f"Session missing 'status' field: {session}"
        status_val = session.get('status')
        assert isinstance(status_val, str) and status_val.strip() != "", f"Session 'status' invalid: {session}"

        # Timestamps: check for at least one timestamp field, often they are named like 'createdAt', 'startedAt', 'endedAt', 'registeredAt', 'timestamp'
        timestamp_fields = ['createdAt', 'startedAt', 'endedAt', 'registeredAt', 'timestamp']
        timestamps_present = any(field in session for field in timestamp_fields)
        assert timestamps_present, f"Session missing expected timestamp fields: {session}"

test_list_sessions()