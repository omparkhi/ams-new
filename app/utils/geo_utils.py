import os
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
    Relies on Werkzeug ProxyFix (x_for=1) for request.remote_addr so spoofed headers are ignored.
    CF-Connecting-IP is only honored when TRUST_CLOUDFLARE=1 is explicitly configured.
    """
    try:
        if os.getenv('TRUST_CLOUDFLARE', '').strip().lower() in ('1', 'true', 'yes'):
            cf_ip = request.headers.get('CF-Connecting-IP', '').strip()
            if cf_ip:
                return cf_ip

        ip = (request.remote_addr or '').strip()
        if not ip and 'X-Forwarded-For' in request.headers:
            # Rightmost non-empty hop if ProxyFix didn't populate remote_addr
            ip = request.headers['X-Forwarded-For'].split(',')[-1].strip()
        if not ip:
            ip = '127.0.0.1'

        # If accessing locally via loopback, resolve active Wi-Fi LAN IP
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
