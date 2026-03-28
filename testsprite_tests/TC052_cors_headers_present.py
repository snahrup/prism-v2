import requests

BASE_URL = "http://localhost:3788"
TIMEOUT = 30

def test_cors_headers_present():
    try:
        # Send OPTIONS request to /api/health
        options_resp = requests.options(f"{BASE_URL}/api/health", timeout=TIMEOUT)
        assert options_resp.status_code == 204 or options_resp.status_code == 200, f"OPTIONS status code unexpected: {options_resp.status_code}"
        assert 'Access-Control-Allow-Origin' in options_resp.headers, "Access-Control-Allow-Origin header missing in OPTIONS response"

        # Send GET request to /api/health
        get_resp = requests.get(f"{BASE_URL}/api/health", timeout=TIMEOUT)
        assert get_resp.status_code == 200, f"GET /api/health status code {get_resp.status_code} not 200"
        # The CORS headers to check usually include Access-Control-Allow-Origin and possibly others like Access-Control-Allow-Methods
        cors_headers = ['Access-Control-Allow-Origin', 'Access-Control-Allow-Methods', 'Access-Control-Allow-Headers']
        cors_present = any(header in get_resp.headers for header in cors_headers)
        assert cors_present, "CORS headers missing in GET /api/health response"
    except requests.RequestException as e:
        assert False, f"Request failed: {e}"

test_cors_headers_present()