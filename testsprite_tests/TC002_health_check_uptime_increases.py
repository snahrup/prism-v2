import requests
import time

BASE_URL = "http://localhost:3788"
TIMEOUT = 30
HEALTH_ENDPOINT = "/api/health"

def test_health_check_uptime_increases():
    url = BASE_URL + HEALTH_ENDPOINT
    try:
        # First GET request to /api/health
        resp1 = requests.get(url, timeout=TIMEOUT)
        assert resp1.status_code == 200, f"First request failed with status {resp1.status_code}"
        json1 = resp1.json()
        assert "uptime" in json1, "First response missing 'uptime'"
        uptime1 = json1["uptime"]
        assert isinstance(uptime1, (int, float)), f"Unexpected uptime type: {type(uptime1)}"

        # Wait 1 second
        time.sleep(1)

        # Second GET request to /api/health
        resp2 = requests.get(url, timeout=TIMEOUT)
        assert resp2.status_code == 200, f"Second request failed with status {resp2.status_code}"
        json2 = resp2.json()
        assert "uptime" in json2, "Second response missing 'uptime'"
        uptime2 = json2["uptime"]
        assert isinstance(uptime2, (int, float)), f"Unexpected uptime type: {type(uptime2)}"

        # Verify uptime increased
        assert uptime2 > uptime1, f"Uptime did not increase: first={uptime1}, second={uptime2}"
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"
    except ValueError:
        assert False, "Response was not valid JSON"

test_health_check_uptime_increases()