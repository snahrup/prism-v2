import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_list_all_tools():
    url = f"{BASE_URL}/api/tools"
    headers = {
        "Accept": "application/json"
    }
    
    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request to list tools failed: {e}"
    
    assert response.status_code == 200, f"Expected status 200, got {response.status_code}"
    
    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"
    
    # Basic expected structure check: data should be dict or list
    # The PRD expects tools info, but no exact schema shown for tools endpoint response,
    # so assume response is a JSON list of tool objects or a dict containing list
    
    tools = None
    if isinstance(data, dict):
        # Try common keys that might contain tools list
        if "ok" in data and data["ok"] is False:
            assert False, f"API returned error: {data.get('error', 'unknown error')}"
        if "tools" in data and isinstance(data["tools"], list):
            tools = data["tools"]
        elif "data" in data and isinstance(data["data"], dict) and "tools" in data["data"]:
            tools = data["data"]["tools"]
        elif "data" in data and isinstance(data["data"], list):
            tools = data["data"]
        else:
            # Fallback: check if root keys might be tools array
            for key in data:
                if isinstance(data[key], list):
                    tools = data[key]
                    break
    elif isinstance(data, list):
        tools = data
    else:
        assert False, "Unexpected response structure"
    
    assert tools is not None, "Tools list not found in response"
    assert isinstance(tools, list), "Tools is not a list"
    assert len(tools) >= 25, f"Expected about 30 tools, got {len(tools)}"
    
    required_categories = {"jira", "calendar", "outlook", "teams", "notion", "desktop", "workflow"}
    found_categories = set()
    
    for tool in tools:
        assert isinstance(tool, dict), "Each tool should be a dictionary"
        assert "name" in tool and isinstance(tool["name"], str) and tool["name"], "Tool missing valid 'name'"
        assert "category" in tool and isinstance(tool["category"], str) and tool["category"], "Tool missing valid 'category'"
        cat_lower = tool["category"].lower()
        found_categories.add(cat_lower)
    
    missing_categories = required_categories - found_categories
    assert not missing_categories, f"Missing expected tool categories: {missing_categories}"

test_list_all_tools()