"""
Test Script: Geofencing, IP Verification, and Company Settings
"""
import sys
import os

# Add parent directory to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.utils.geo_utils import calculate_haversine_distance, is_ip_matching
from app import create_app
from app.utils.db_utils import get_db_connection

def run_tests():
    print("======================================================")
    print("TEST 1: Haversine Mathematical Distance Calculation")
    print("======================================================")
    # Test case: Office at Shaniwar Wada, Pune (18.519570, 73.855350)
    office_lat, office_lon = 18.519570, 73.855350

    # 1. Nearby position (inside building, ~15m away)
    near_lat, near_lon = 18.519650, 73.855420
    dist_near = calculate_haversine_distance(near_lat, near_lon, office_lat, office_lon)
    print(f"Nearby scan distance: {dist_near} meters (Expected: < 30m)")
    assert 0 <= dist_near <= 30, f"Distance too large: {dist_near}"

    # 2. Far position (at home / another city, ~5.2 km away)
    far_lat, far_lon = 18.558000, 73.880000
    dist_far = calculate_haversine_distance(far_lat, far_lon, office_lat, office_lon)
    print(f"Far scan distance: {dist_far} meters (~{round(dist_far/1000, 1)} km) (Expected: > 4000m)")
    assert dist_far > 4000, f"Distance too small: {dist_far}"
    print("Haversine math tests PASSED!")

    print("\n======================================================")
    print("TEST 2: IP Whitelist Matching Logic")
    print("======================================================")
    assert is_ip_matching('103.21.124.89', '103.21.124.89') is True
    assert is_ip_matching('103.21.124.90', '103.21.124.89') is False
    assert is_ip_matching('192.168.1.45', '192.168.1.*') is True
    assert is_ip_matching('10.0.0.5', '192.168.1.*') is False
    assert is_ip_matching('any_ip', '') is True  # Blank pattern allows any IP
    print("IP matching tests PASSED!")

    print("\n======================================================")
    print("TEST 3: Flask Application & Database Settings")
    print("======================================================")
    app = create_app()
    with app.test_client() as client:
        # Check /company/my-ip endpoint
        ip_res = client.get('/api/company/my-ip')
        print(f"GET /api/company/my-ip status: {ip_res.status_code}, response: {ip_res.get_json()}")
        assert ip_res.status_code == 200
        assert 'ip' in ip_res.get_json()

        # Check DB connection and columns
        conn = get_db_connection()
        assert conn is not None
        cursor = conn.cursor()
        cursor.execute('SELECT "Company ID", "Company Name", "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled", "Office IP", "IP Verification Enabled" FROM Companies LIMIT 1')
        row = cursor.fetchone()
        if row:
            print(f"Database company row loaded: {dict(row)}")
        conn.close()

    print("\n======================================================")
    print("ALL GEOFENCING & IP RECURRING TESTS PASSED 100%!")
    print("======================================================")

if __name__ == '__main__':
    run_tests()
