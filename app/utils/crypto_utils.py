"""
crypto_utils.py - Centralized encryption & secret management for Attendify.
Uses Fernet (AES-128-CBC + HMAC-SHA256) for biometric vectors and sensitive PII.
"""

import os
import json
import pickle
import base64
import hashlib
import logging
from functools import lru_cache
from cryptography.fernet import Fernet, InvalidToken

logger = logging.getLogger(__name__)

_DEFAULT_JWT_PLACEHOLDER = 'ams-jwt-secret-key-2026-production'
_DEFAULT_FLASK_PLACEHOLDER = 'ams-secret-key-production-2026'
_STR_PREFIX = 'enc:v1:'


def is_production_env():
    """Return True when running in production mode."""
    env = (os.getenv('FLASK_ENV') or os.getenv('ENVIRONMENT') or '').strip().lower()
    return env == 'production' or os.getenv('RENDER', '').lower() == 'true'


def get_jwt_secret():
    """Return JWT signing key; enforce strong non-default secret in production."""
    secret = (os.getenv('JWT_SECRET') or '').strip()
    if is_production_env() and (not secret or secret == _DEFAULT_JWT_PLACEHOLDER or len(secret) < 16):
        raise RuntimeError('JWT_SECRET must be set to a strong secret (>= 16 chars) in production.')
    return secret or _DEFAULT_JWT_PLACEHOLDER


def get_flask_secret():
    """Return Flask session secret key; enforce strong secret in production."""
    secret = (os.getenv('FLASK_SECRET_KEY') or '').strip()
    if is_production_env() and (not secret or secret == _DEFAULT_FLASK_PLACEHOLDER or len(secret) < 16):
        raise RuntimeError('FLASK_SECRET_KEY must be set to a strong secret (>= 16 chars) in production.')
    return secret or _DEFAULT_FLASK_PLACEHOLDER


def _derive_fernet_key(secret_material):
    digest = hashlib.sha256(secret_material.encode('utf-8')).digest()
    return base64.urlsafe_b64encode(digest)


@lru_cache(maxsize=1)
def get_fernet():
    """Return cached Fernet cipher built from DATA_ENCRYPTION_KEY (or dev fallback)."""
    raw_key = (os.getenv('DATA_ENCRYPTION_KEY') or '').strip()
    if not raw_key:
        if is_production_env():
            raise RuntimeError('DATA_ENCRYPTION_KEY environment variable is required in production.')
        logger.warning('DATA_ENCRYPTION_KEY not set; using development derived key.')
        raw_key = f"{get_jwt_secret()}:attendify-dev-data-key"

    try:
        return Fernet(raw_key.encode('utf-8'))
    except Exception:
        return Fernet(_derive_fernet_key(raw_key))


def encrypt_bytes(raw_bytes):
    """Encrypt raw bytes with Fernet authenticated encryption."""
    return get_fernet().encrypt(raw_bytes)


def decrypt_bytes(token_bytes):
    """Decrypt Fernet-encrypted bytes."""
    return get_fernet().decrypt(token_bytes)


def encrypt_str(plaintext):
    """Encrypt non-empty string with enc:v1: prefix (idempotent)."""
    s = '' if plaintext is None else str(plaintext).strip()
    if not s:
        return ''
    if s.startswith(_STR_PREFIX):
        return s
    token = get_fernet().encrypt(s.encode('utf-8')).decode('ascii')
    return f"{_STR_PREFIX}{token}"


def decrypt_str(value):
    """Decrypt enc:v1:-prefixed string; passes through legacy plaintext safely."""
    s = '' if value is None else str(value).strip()
    if not s:
        return ''
    if not s.startswith(_STR_PREFIX):
        return s
    token = s[len(_STR_PREFIX):].encode('ascii')
    try:
        return get_fernet().decrypt(token).decode('utf-8')
    except InvalidToken:
        logger.error('Failed to decrypt sensitive string field (invalid key or tampered ciphertext).')
        return ''


def encrypt_vectors_payload(vectors):
    """Serialize 128-d numpy/float vectors to JSON and encrypt with Fernet."""
    serializable = [
        [float(x) for x in (v.tolist() if hasattr(v, 'tolist') else v)]
        for v in (vectors or [])
    ]
    payload = json.dumps(serializable, separators=(',', ':')).encode('utf-8')
    return encrypt_bytes(payload)


def decrypt_vectors_payload(raw_bytes):
    """
    Decrypt Fernet-encrypted JSON biometric vectors.
    Supports plain UTF-8 JSON and legacy unencrypted pickle fallback during migration.
    """
    if not raw_bytes:
        return []
    data_bytes = bytes(raw_bytes)
    try:
        plain_bytes = decrypt_bytes(data_bytes)
    except InvalidToken:
        plain_bytes = data_bytes
    except Exception:
        return []

    try:
        parsed = json.loads(plain_bytes.decode('utf-8'))
        if isinstance(parsed, list):
            return parsed
    except Exception:
        pass

    # Legacy compatibility: existing unencrypted pickle rows start with protocol byte 0x80.
    if data_bytes[:1] == b'\x80':
        try:
            legacy = pickle.loads(data_bytes)
            if isinstance(legacy, list):
                return legacy
        except Exception:
            pass
    return []
