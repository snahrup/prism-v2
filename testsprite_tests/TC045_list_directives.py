import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_list_directives():
    url = f"{BASE_URL}/api/directives"
    headers = {
        "Accept": "application/json",
    }

    try:
        response = requests.get(url, headers=headers, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request to list directives failed: {e}"

    assert response.status_code == 200, f"Expected status 200 but got {response.status_code}"

    try:
        data = response.json()
    except ValueError:
        assert False, "Response is not valid JSON"

    # Response should contain the directives list
    # The PRD does not specify exact response schema,
    # but we expect a list of directive plugins in the JSON root or data field.
    # We'll handle both cases gracefully.
    directives = None
    if isinstance(data, dict):
        if "directives" in data and isinstance(data["directives"], list):
            directives = data["directives"]
        elif "data" in data and isinstance(data["data"], dict) and "directives" in data["data"] and isinstance(data["data"]["directives"], list):
            directives = data["data"]["directives"]
        else:
            # Fallback: if top level is list?
            for v in data.values():
                if isinstance(v, list):
                    directives = v
                    break
    elif isinstance(data, list):
        directives = data

    assert directives is not None, "Directives list not found in response"
    assert isinstance(directives, list), "Directives should be a list"
    assert len(directives) == 31, f"Expected 31 directive plugins but found {len(directives)}"

    # Known directives to check present by name
    known_directives = {"jira", "email", "teams", "calendar", "memory", "notion", "task", "agent", "rule", "desktop", "workflow"}

    # Check directives names exist
    # Each directive assumed to have a "name" field (likely string)
    directive_names = set()
    for directive in directives:
        if isinstance(directive, dict):
            name = directive.get("name") or directive.get("id") or directive.get("directive")
            if isinstance(name, str):
                directive_names.add(name.lower())

    missing = known_directives - directive_names
    assert not missing, f"Missing expected known directives: {sorted(missing)}"

test_list_directives()