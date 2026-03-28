import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEADERS = {
    "Content-Type": "application/json",
    "Accept": "application/json",
}

def test_approve_reject_action_invalid_id():
    nonexistent_id = "nonexistent-id"
    approve_url = f"{BASE_URL}/api/actions/{nonexistent_id}/approve"
    reject_url = f"{BASE_URL}/api/actions/{nonexistent_id}/reject"

    # POST /api/actions/nonexistent-id/approve - expect graceful error
    try:
        response_approve = requests.post(approve_url, headers=HEADERS, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request to approve action failed: {e}"
    assert response_approve.status_code in [404,400], f"Unexpected status code for approve: {response_approve.status_code}"
    try:
        json_approve = response_approve.json()
    except Exception:
        assert False, "Approve response is not valid JSON"
    assert json_approve.get("ok") is False or response_approve.status_code == 404, "Approve response ok should be false or 404 status"
    # We expect an error message stating the action doesn't exist
    error_msg_approve = json_approve.get("error") or json_approve.get("message") or ""
    assert "not found" in error_msg_approve.lower() or "nonexistent" in error_msg_approve.lower() or error_msg_approve != "", "Approve response error message missing or unclear"

    # POST /api/actions/nonexistent-id/reject with {reason:'test'} - expect graceful error
    reject_payload = {"reason": "test"}
    try:
        response_reject = requests.post(reject_url, headers=HEADERS, json=reject_payload, timeout=TIMEOUT)
    except requests.RequestException as e:
        assert False, f"Request to reject action failed: {e}"
    assert response_reject.status_code in [404,400], f"Unexpected status code for reject: {response_reject.status_code}"
    try:
        json_reject = response_reject.json()
    except Exception:
        assert False, "Reject response is not valid JSON"
    assert json_reject.get("ok") is False or response_reject.status_code == 404, "Reject response ok should be false or 404 status"
    error_msg_reject = json_reject.get("error") or json_reject.get("message") or ""
    assert "not found" in error_msg_reject.lower() or "nonexistent" in error_msg_reject.lower() or error_msg_reject != "", "Reject response error message missing or unclear"

test_approve_reject_action_invalid_id()