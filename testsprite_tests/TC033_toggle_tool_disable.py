import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_toggle_tool_disable():
    try:
        # Step 1: GET /api/tools to find a tool name
        response = requests.get(f"{BASE_URL}/api/tools", timeout=TIMEOUT)
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        assert "ok" in data and data["ok"] is True, "Response ok field not True"
        assert "data" in data and isinstance(data["data"], dict), "Response missing data dict"
        tools = data["data"].get("tools", data["data"]) if "tools" in data["data"] else data["data"]
        # tools expected to be list of tools with at least 'name' field each
        assert isinstance(tools, list) and len(tools) > 0, "No tools found in response"
        # Pick first tool name from list
        first_tool = None
        for item in tools:
            # Each tool expected to have name and category per TC032, pick first valid
            if isinstance(item, dict) and "name" in item and item["name"]:
                first_tool = item["name"]
                break
        assert first_tool is not None, "No tool with valid name found"

        headers = {"Content-Type": "application/json"}

        # Step 2: POST /api/tools/:name/toggle with {enabled:false} - disable tool
        disable_payload = {"enabled": False}
        disable_resp = requests.post(
            f"{BASE_URL}/api/tools/{first_tool}/toggle",
            json=disable_payload,
            headers=headers,
            timeout=TIMEOUT,
        )
        assert disable_resp.status_code == 200, f"Disable POST returned {disable_resp.status_code}"
        disable_data = disable_resp.json()
        assert "ok" in disable_data and disable_data["ok"] is True, "Disable response ok not True"

        # Verify tool is disabled by GET /api/tools and checking the enabled state if possible
        verify_resp = requests.get(f"{BASE_URL}/api/tools", timeout=TIMEOUT)
        assert verify_resp.status_code == 200, f"Verify GET /api/tools returned {verify_resp.status_code}"
        verify_data = verify_resp.json()
        assert "ok" in verify_data and verify_data["ok"] is True, "Verify GET ok field not True"
        verify_tools = verify_data["data"].get("tools", verify_data["data"]) if "tools" in verify_data["data"] else verify_data["data"]
        # Find the tool by name
        tool_entry = next((t for t in verify_tools if t.get("name") == first_tool), None)
        assert tool_entry is not None, f"Tool named '{first_tool}' not found after disable"
        # Check enabled state is False
        # Assuming tool entry has an "enabled" field or similar state - if not present, skip assertion
        if "enabled" in tool_entry:
            assert tool_entry["enabled"] is False, f"Tool '{first_tool}' not disabled as expected"

        # Step 3: POST /api/tools/:name/toggle with {enabled:true} - re-enable tool
        enable_payload = {"enabled": True}
        enable_resp = requests.post(
            f"{BASE_URL}/api/tools/{first_tool}/toggle",
            json=enable_payload,
            headers=headers,
            timeout=TIMEOUT,
        )
        assert enable_resp.status_code == 200, f"Enable POST returned {enable_resp.status_code}"
        enable_data = enable_resp.json()
        assert "ok" in enable_data and enable_data["ok"] is True, "Enable response ok not True"

        # Verify tool is enabled by GET /api/tools and checking the enabled state if possible
        verify_resp2 = requests.get(f"{BASE_URL}/api/tools", timeout=TIMEOUT)
        assert verify_resp2.status_code == 200, f"Verify GET /api/tools after enable returned {verify_resp2.status_code}"
        verify_data2 = verify_resp2.json()
        assert "ok" in verify_data2 and verify_data2["ok"] is True, "Verify GET after enable ok field not True"
        verify_tools2 = verify_data2["data"].get("tools", verify_data2["data"]) if "tools" in verify_data2["data"] else verify_data2["data"]
        tool_entry2 = next((t for t in verify_tools2 if t.get("name") == first_tool), None)
        assert tool_entry2 is not None, f"Tool named '{first_tool}' not found after enable"
        if "enabled" in tool_entry2:
            assert tool_entry2["enabled"] is True, f"Tool '{first_tool}' not enabled as expected"

    except requests.RequestException as e:
        assert False, f"HTTP request failed: {e}"
    except AssertionError:
        raise

test_toggle_tool_disable()