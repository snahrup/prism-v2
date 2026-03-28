import requests


def test_memory_category_filter():
    base_url = "http://localhost:3788"
    headers = {"Content-Type": "application/json"}
    timeout = 30
    created_ids = []

    try:
        # Create memory with category 'decision'
        payload_decision = {
            "category": "decision",
            "key": "decision-1",
            "value": "chose TypeScript"
        }
        resp_decision = requests.post(
            f"{base_url}/api/memory",
            json=payload_decision,
            headers=headers,
            timeout=timeout,
        )
        assert resp_decision.status_code == 200, f"Unexpected status {resp_decision.status_code} for decision POST"
        resp_decision_json = resp_decision.json()
        assert resp_decision_json.get("ok") is True, f"API returned not ok for decision POST: {resp_decision_json}"
        # If response returns the created entry with id, capture it for deletion
        if "data" in resp_decision_json and "id" in resp_decision_json["data"]:
            created_ids.append(resp_decision_json["data"]["id"])

        # Create memory with category 'pattern'
        payload_pattern = {
            "category": "pattern",
            "key": "pattern-1",
            "value": "always use WAL mode"
        }
        resp_pattern = requests.post(
            f"{base_url}/api/memory",
            json=payload_pattern,
            headers=headers,
            timeout=timeout,
        )
        assert resp_pattern.status_code == 200, f"Unexpected status {resp_pattern.status_code} for pattern POST"
        resp_pattern_json = resp_pattern.json()
        assert resp_pattern_json.get("ok") is True, f"API returned not ok for pattern POST: {resp_pattern_json}"
        if "data" in resp_pattern_json and "id" in resp_pattern_json["data"]:
            created_ids.append(resp_pattern_json["data"]["id"])

        # GET memories with category=decision
        resp_get_decision = requests.get(
            f"{base_url}/api/memory",
            params={"category": "decision"},
            headers=headers,
            timeout=timeout,
        )
        assert resp_get_decision.status_code == 200, f"Unexpected status {resp_get_decision.status_code} for GET decision"
        resp_get_decision_json = resp_get_decision.json()
        assert resp_get_decision_json.get("ok") is True, f"API returned not ok for GET decision: {resp_get_decision_json}"
        results_decision = resp_get_decision_json.get("data", {}).get("results", [])
        # Every returned memory must have category 'decision'
        for mem in results_decision:
            assert mem.get("category") == "decision", f"Memory item with wrong category returned: {mem}"

        # Verify at least one memory with key 'decision-1' and value 'chose TypeScript' is present
        found_decision = any(
            mem.get("category") == "decision" and mem.get("key") == "decision-1" and mem.get("value") == "chose TypeScript"
            for mem in results_decision
        )
        assert found_decision, "Posted decision memory not found in GET response"

        # GET memories with category=pattern
        resp_get_pattern = requests.get(
            f"{base_url}/api/memory",
            params={"category": "pattern"},
            headers=headers,
            timeout=timeout,
        )
        assert resp_get_pattern.status_code == 200, f"Unexpected status {resp_get_pattern.status_code} for GET pattern"
        resp_get_pattern_json = resp_get_pattern.json()
        assert resp_get_pattern_json.get("ok") is True, f"API returned not ok for GET pattern: {resp_get_pattern_json}"
        results_pattern = resp_get_pattern_json.get("data", {}).get("results", [])
        # Every returned memory must have category 'pattern'
        for mem in results_pattern:
            assert mem.get("category") == "pattern", f"Memory item with wrong category returned: {mem}"

        # Verify at least one memory with key 'pattern-1' and value 'always use WAL mode' is present
        found_pattern = any(
            mem.get("category") == "pattern" and mem.get("key") == "pattern-1" and mem.get("value") == "always use WAL mode"
            for mem in results_pattern
        )
        assert found_pattern, "Posted pattern memory not found in GET response"

    finally:
        # Cleanup - delete the created memories if IDs are known
        for mem_id in created_ids:
            try:
                del_resp = requests.delete(
                    f"{base_url}/api/memory/{mem_id}",
                    headers=headers,
                    timeout=timeout,
                )
                # Accept 200 or 204 as successful deletion
                assert del_resp.status_code in (200, 204), f"Failed to delete memory id {mem_id}"
            except Exception:
                # Swallow exceptions during cleanup
                pass


test_memory_category_filter()