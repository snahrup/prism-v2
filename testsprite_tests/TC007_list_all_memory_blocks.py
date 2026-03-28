import requests

def test_list_all_memory_blocks():
    base_url = "http://localhost:3788"
    url = f"{base_url}/api/blocks"
    expected_blocks = {
        "user_profile",
        "meeting_context",
        "active_projects",
        "people_network",
        "screen_context",
        "transcript_summary",
        "coaching",
        "action_items",
        "decisions_made",
        "open_questions",
        "calendar_awareness",
        "communication_threads",
        "strategic_insights",
        "chat_context",
        "digest"
    }
    headers = {
        "Accept": "application/json"
    }

    try:
        response = requests.get(url, headers=headers, timeout=30)
        response.raise_for_status()
    except Exception as e:
        assert False, f"HTTP request failed: {e}"

    json_resp = response.json()

    blocks = json_resp
    assert isinstance(blocks, list), "Response is not a list as expected"

    found_block_labels = set()
    for block in blocks:
        assert isinstance(block, dict), "Block entry is not a dict"
        assert "label" in block and isinstance(block["label"], str) and block["label"], "Block missing or invalid 'label'"
        assert "schema" in block and isinstance(block["schema"], dict), "Block missing or invalid 'schema'"
        found_block_labels.add(block["label"])

    missing_blocks = expected_blocks - found_block_labels
    assert not missing_blocks, f"Missing expected memory blocks: {missing_blocks}"
    assert len(found_block_labels) == 15, f"Expected 15 blocks but found {len(found_block_labels)}"


test_list_all_memory_blocks()
