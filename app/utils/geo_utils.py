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
