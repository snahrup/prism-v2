import requests
import time

def test_sse_event_stream_connects():
    url = "http://localhost:3788/api/stream/events"
    headers = {
        "Accept": "text/event-stream"
    }
    timeout = 30
    try:
        with requests.get(url, headers=headers, stream=True, timeout=timeout) as response:
            assert response.status_code == 200, f"Expected status 200, got {response.status_code}"
            content_type = response.headers.get("Content-Type", "")
            assert content_type.startswith("text/event-stream"), f"Expected Content-Type starting with 'text/event-stream' but got '{content_type}'"
            # Keep the connection open for 2 seconds to receive events
            time.sleep(2)
    except requests.RequestException as e:
        assert False, f"Request to SSE endpoint failed: {e}"

test_sse_event_stream_connects()