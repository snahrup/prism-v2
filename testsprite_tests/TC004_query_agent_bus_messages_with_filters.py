import requests
from datetime import datetime, timedelta

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_query_agent_bus_messages_with_filters():
    # First, get a valid agentId from /api/agents
    agents_resp = requests.get(f"{BASE_URL}/api/agents", timeout=TIMEOUT)
    assert agents_resp.status_code == 200, f"Failed to get agents, status {agents_resp.status_code}"
    agents_json = agents_resp.json()
    # agents_json should be a list of agents
    if isinstance(agents_json, dict):
        # try to find agents list in keys
        if 'agents' in agents_json and isinstance(agents_json['agents'], list):
            agents_list = agents_json['agents']
        elif 'data' in agents_json and isinstance(agents_json['data'], list):
            agents_list = agents_json['data']
        else:
            agents_list = []
    elif isinstance(agents_json, list):
        agents_list = agents_json
    else:
        agents_list = []

    assert isinstance(agents_list, list) and len(agents_list) > 0, "No agents found"
    agent_id = agents_list[0].get("id")
    assert agent_id, "Agent ID not found in agent data"

    # To get a valid type, try to query messages without filters to find type values
    params = {"agentId": agent_id, "limit": 5}
    messages_resp = requests.get(f"{BASE_URL}/api/messages", params=params, timeout=TIMEOUT)
    assert messages_resp.status_code == 200, f"Failed to get messages, status {messages_resp.status_code}"
    messages_json = messages_resp.json()
    # messages_json should be a list of messages directly
    assert isinstance(messages_json, list), "Messages response is not a list"
    messages_data = messages_json
    
    # Extract distinct types from messages, pick one if available
    types = set()
    for msg in messages_data:
        t = msg.get("type")
        if t:
            types.add(t)
    message_type = next(iter(types), None)

    # Compose additional query parameters
    limit = 10
    offset = 0
    # Use since param as ISO8601 datetime string for past 1 day
    since_dt = datetime.utcnow() - timedelta(days=1)
    since = since_dt.replace(microsecond=0).isoformat() + 'Z'

    # Build full query parameters for filter test
    query_params = {
        "agentId": agent_id,
        "limit": limit,
        "offset": offset,
        "since": since
    }
    if message_type:
        query_params["type"] = message_type

    # Send filtered request
    filtered_resp = requests.get(f"{BASE_URL}/api/messages", params=query_params, timeout=TIMEOUT)
    assert filtered_resp.status_code == 200, f"Filtered messages request failed with status {filtered_resp.status_code}"
    filtered_json = filtered_resp.json()
    # filtered_json should be a list
    assert isinstance(filtered_json, list), "Filtered messages response is not a list"
    filtered_data = filtered_json

    # Verify messages match filters and are ordered by time ascending
    previous_timestamp = None
    since_dt_parsed = datetime.fromisoformat(since.rstrip('Z'))
    for msg in filtered_data:
        # Check agentId match
        assert msg.get("agentId") == agent_id, f"Message agentId mismatch: expected {agent_id}, got {msg.get('agentId')}"
        # Check type match if provided
        if message_type:
            assert msg.get("type") == message_type, f"Message type mismatch: expected {message_type}, got {msg.get('type')}"
        # Check since filter (msg should be >= since)
        msg_time_str = msg.get("timestamp")
        assert msg_time_str, "Message missing timestamp field"
        # Parse ISO8601 timestamp
        try:
            msg_time = datetime.fromisoformat(msg_time_str.rstrip('Z'))
        except Exception:
            # Fail test if timestamp format unexpected
            assert False, f"Invalid timestamp format in message: {msg_time_str}"
        assert msg_time >= since_dt_parsed, f"Message timestamp {msg_time} is before since filter {since_dt_parsed}"
        # Check ordering
        if previous_timestamp is not None:
            assert msg_time >= previous_timestamp, "Messages not ordered ascending by timestamp"
        previous_timestamp = msg_time

    # If no messages returned, that's acceptable but log it
    # So no assertion on empty result here

test_query_agent_bus_messages_with_filters()
