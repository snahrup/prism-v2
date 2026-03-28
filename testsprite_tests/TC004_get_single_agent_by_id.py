import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
AGENT_IDS = ['chat', 'listener', 'memory', 'summary', 'task', 'vision']

def test_get_single_agent_by_id():
    headers = {
        "Accept": "application/json"
    }
    
    # Helper function to validate agent data structure
    def validate_agent(agent, expected_id=None):
        assert isinstance(agent, dict), "Agent data is not a dict"
        if expected_id:
            assert agent.get('agentId') == expected_id, f"Expected agentId '{expected_id}', got '{agent.get('agentId')}'"
        assert 'status' in agent, "Missing 'status' in agent data"
        assert agent['status'] in ('healthy','degraded','failed','stopped'), "Agent status invalid"
        assert 'errorCount' in agent and isinstance(agent['errorCount'], (int,float)), "Missing or invalid 'errorCount'"
        assert 'circuitState' in agent and isinstance(agent['circuitState'], str), "Missing or invalid 'circuitState'"
        assert 'uptime' in agent and isinstance(agent['uptime'], (int,float)), "Missing or invalid 'uptime'"
    
    # First GET /api/agents/chat and validate response
    url = f"{BASE_URL}/api/agents/chat"
    try:
        resp = requests.get(url, headers=headers, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request to {url} failed with exception: {e}"
    assert resp.status_code == 200, f"Expected 200 for {url}, got {resp.status_code}"
    try:
        json_body = resp.json()
    except ValueError:
        assert False, f"Response from {url} is not valid JSON"
    
    assert json_body.get('ok') is True, f"Response ok field is not true for {url}"
    data = json_body.get('data')
    assert data and isinstance(data, dict), f"Missing or invalid 'data' in response for {url}"
    validate_agent(data, expected_id='chat')
    
    # Then GET /api/agents/{id} for each agent in listener, memory, summary, task, vision
    for agent_id in AGENT_IDS:
        url = f"{BASE_URL}/api/agents/{agent_id}"
        try:
            resp = requests.get(url, headers=headers, timeout=TIMEOUT)
        except requests.RequestException as e:
            assert False, f"Request to {url} failed with exception: {e}"
        
        assert resp.status_code == 200, f"Expected 200 for {url}, got {resp.status_code}"
        try:
            json_body = resp.json()
        except ValueError:
            assert False, f"Response from {url} is not valid JSON"
        
        assert json_body.get('ok') is True, f"Response ok field is not true for {url}"
        data = json_body.get('data')
        assert data and isinstance(data, dict), f"Missing or invalid 'data' in response for {url}"
        validate_agent(data, expected_id=agent_id)

test_get_single_agent_by_id()