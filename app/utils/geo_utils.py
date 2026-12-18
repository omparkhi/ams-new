import math
import socket
import logging

logger = logging.getLogger(__name__)


def get_lan_ip():
    """
    Returns the host machine's active local Wi-Fi / Ethernet adapter IP.
    Runs locally in microseconds with zero external overhead.
    """
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('8.8.8.8', 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return '127.0.0.1'


def calculate_haversine_distance(lat1, lon1, lat2, lon2):
    """
    Computes distance between two GPS coordinates in meters using the spherical Haversine formula.
    100% mathematical, runs locally in microseconds with zero external API costs.
    
    Returns:
        int: Distance in meters (rounded). Returns -1 on invalid coordinates.
    """
    try:
        lat1, lon1, lat2, lon2 = float(lat1), float(lon1), float(lat2), float(lon2)
        R = 6371000.0  # Radius of Earth in meters
        phi1 = math.radians(lat1)
        phi2 = math.radians(lat2)
        delta_phi = math.radians(lat2 - lat1)
        delta_lambda = math.radians(lon2 - lon1)

        a = math.sin(delta_phi / 2.0) ** 2 + \
            math.cos(phi1) * math.cos(phi2) * \
            math.sin(delta_lambda / 2.0) ** 2

        c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
        return int(round(R * c))
    except Exception as e:
        logger.error(f"Error calculating Haversine distance: {e}")
        return -1


def extract_client_ip(request):
    """
    Extracts the client's public or office network IP address from incoming Flask request.
    Handles proxies, load balancers (Vercel, Render, Cloudflare), and direct connections.
    If accessing locally via loopback (127.0.0.1), resolves to the actual Wi-Fi LAN IP (e.g. 192.168.x.x).
    """
    try:
        # Check standard reverse proxy headers
        if 'CF-Connecting-IP' in request.headers:
            return request.headers['CF-Connecting-IP'].strip()
        
        if 'X-Forwarded-For' in request.headers:
            forwarded = request.headers['X-Forwarded-For']
            # First IP in the list is the original client IP
            return forwarded.split(',')[0].strip()
        
        if 'X-Real-IP' in request.headers:
            return request.headers['X-Real-IP'].strip()
            
        ip = request.remote_addr or '127.0.0.1'
        # If request came from localhost/loopback, detect the actual active LAN Wi-Fi adapter IP
        if ip in ('127.0.0.1', '::1', 'localhost'):
            lan_ip = get_lan_ip()
            if lan_ip and lan_ip != '127.0.0.1':
                return lan_ip
        return ip
    except Exception as e:
        logger.error(f"Error extracting client IP: {e}")
        return request.remote_addr or '127.0.0.1'


def is_ip_matching(client_ip, allowed_ip_pattern):
    """
    Validates if client_ip matches the company's allowed office IP.
    Supports exact match, comma-separated IPs, and subnets ending with wildcard (*).
    Also supports loopback requests resolving to the machine's active Wi-Fi LAN IP.
    """
    if not allowed_ip_pattern or not allowed_ip_pattern.strip():
        return True
    
    clean_client = (client_ip or '').strip()
    patterns = [p.strip() for p in allowed_ip_pattern.split(',') if p.strip()]
    
    candidate_ips = [clean_client]
    if clean_client in ('127.0.0.1', '::1', 'localhost'):
        lan_ip = get_lan_ip()
        if lan_ip and lan_ip not in candidate_ips:
            candidate_ips.append(lan_ip)
    
    for pat in patterns:
        for c_ip in candidate_ips:
            if pat == c_ip:
                return True
            # Handle subnet like 192.168.29.* or 103.21.*
            if pat.endswith('*') and c_ip.startswith(pat[:-1]):
                return True
            
    return False


def verify_geofence_for_scan(emp_lat, emp_lon, geofence_enabled, candidate_zones, is_admin_kiosk=False, is_college=False):
    """
    Validates incoming scan GPS coordinates against one or more allowed geofence zones.
    candidate_zones: list of {'name': str, 'latitude': float, 'longitude': float, 'radius': int}.
    Returns (allowed: bool, http_status: int, err_code: str | None, location_status_or_err: str).
    """
    if geofence_enabled not in [1, True, '1', 'true', 'True']:
        return True, 200, None, 'Verified', None

    valid_zones = [
        z for z in (candidate_zones or [])
        if z.get('latitude') is not None and z.get('longitude') is not None
    ]
    if not valid_zones:
        return True, 200, None, 'Verified', None

    if emp_lat is None or emp_lon is None or str(emp_lat).strip() == '' or str(emp_lon).strip() == '':
        if is_admin_kiosk:
            return True, 200, None, 'Admin Desk Kiosk', None
        msg = (
            'Location permission required. Please enable GPS on this device to verify classroom/campus presence.'
            if is_college else
            'Location permission required. Please enable GPS on this device to verify in-office presence.'
        )
        return False, 400, 'location_required', msg, None

    evaluated = []
    for z in valid_zones:
        dist = calculate_haversine_distance(emp_lat, emp_lon, z['latitude'], z['longitude'])
        if dist != -1:
            evaluated.append((dist, int(z.get('radius') or (25 if is_college else 100)), z.get('name') or 'Campus'))

    if not evaluated:
        if is_admin_kiosk:
            return True, 200, None, 'Admin Desk Kiosk', None
        msg = (
            'Could not calculate GPS distance from campus. Please retry with a clear GPS signal.'
            if is_college else
            'Could not calculate GPS distance from office. Please retry with a clear GPS signal.'
        )
        return False, 400, 'location_error', msg, None

    matched = [item for item in evaluated if item[0] <= item[1]]
    if matched:
        best_dist, _, best_name = min(matched, key=lambda x: x[0])
        status_label = f'In {best_name} ({best_dist}m)' if is_college else f'In-Office ({best_dist}m)'
        return True, 200, None, status_label, best_dist

    nearest_dist, nearest_rad, nearest_name = min(evaluated, key=lambda x: x[0])
    if is_admin_kiosk:
        return True, 200, None, f'Admin Desk Kiosk ({nearest_dist}m)', nearest_dist

    dist_str = f"{round(nearest_dist / 1000.0, 1)} km" if nearest_dist >= 1000 else f"{nearest_dist} meters"
    if is_college:
        zone_hint = f' ({nearest_name})' if nearest_name else ''
        msg = f'Attendance Rejected: You are outside registered classroom / lab premises{zone_hint} (Current distance: {dist_str}, Allowed: {nearest_rad}m).'
    else:
        msg = f'Attendance Rejected: You are outside registered office premises (Current distance: {dist_str}, Allowed: {nearest_rad}m).'
    return False, 403, 'outside_geofence', msg, nearest_dist
