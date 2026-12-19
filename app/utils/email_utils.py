"""
Brevo Transactional Email & OTP Verification utilities for Attendify.
"""

import os
import json
import html
import hmac
import hashlib
import secrets
import logging
import datetime
import urllib.request
import urllib.error
import jwt
from app.utils.crypto_utils import get_jwt_secret

logger = logging.getLogger(__name__)

JWT_SECRET = get_jwt_secret()
BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email'
VALID_OTP_PURPOSES = ('org_signup', 'member_signup', 'branch_setup', 'password_reset')
OTP_RESEND_COOLDOWN_SECONDS = 45
OTP_MAX_ATTEMPTS = 5


def get_otp_expiry_seconds():
    """Return configured OTP lifetime in seconds (minimum 120s, default 600s)."""
    try:
        return max(120, int(os.getenv('OTP_EXPIRY_SECONDS', '600')))
    except (TypeError, ValueError):
        return 600


def hash_otp(email, purpose, otp_code):
    """Derive deterministic HMAC-SHA256 digest of an OTP scoped to email and purpose."""
    msg = f"{email.strip().lower()}|{purpose}|{str(otp_code).strip()}".encode('utf-8')
    return hmac.new(JWT_SECRET.encode('utf-8'), msg, hashlib.sha256).hexdigest()


def generate_otp_code():
    """Generate a cryptographically random 6-digit numeric verification code."""
    return f"{secrets.randbelow(900000) + 100000}"


def generate_otp_verified_token(email, purpose):
    """Issue a short-lived signed token proving OTP ownership for an email and purpose."""
    now = datetime.datetime.utcnow()
    payload = {
        'type': 'email_otp_verified',
        'email': email.strip().lower(),
        'purpose': purpose,
        'verified': True,
        'iat': now,
        'exp': now + datetime.timedelta(minutes=25),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm='HS256')


def verify_otp_verified_token(token, expected_email, expected_purpose):
    """Validate an OTP verification token against the expected email and purpose."""
    if not token or not expected_email:
        return False, 'Email verification is required. Please verify your email with the 6-digit code first.'

    try:
        decoded = jwt.decode(token, JWT_SECRET, algorithms=['HS256'])
    except jwt.ExpiredSignatureError:
        return False, 'Email verification expired. Please request a new OTP code.'
    except Exception:
        return False, 'Invalid email verification token. Please verify your email again.'

    if (
        decoded.get('type') != 'email_otp_verified'
        or not decoded.get('verified')
        or decoded.get('purpose') != expected_purpose
        or (decoded.get('email') or '').strip().lower() != expected_email.strip().lower()
    ):
        return False, 'Verified email does not match this request. Please verify your email again.'

    return True, None


def _purpose_copy(purpose):
    if purpose == 'member_signup':
        return (
            'Verify your Attendify Member Email',
            'Member Portal Verification',
            'Use the verification code below to confirm your email and proceed to biometric enrollment.'
        )
    if purpose == 'branch_setup':
        return (
            'Verify your Branch Manager Email',
            'Branch Setup Verification',
            'Use the verification code below to link and verify your email for your branch dashboard.'
        )
    if purpose == 'password_reset':
        return (
            'Reset your Attendify Password',
            'Password Reset Verification',
            'Use the 6-digit verification code below to reset the password for your Attendify account.'
        )
    return (
        'Verify your Attendify Workspace Email',
        'Organization Signup Verification',
        'Use the verification code below to confirm your work email and create your Attendify workspace.'
    )


def send_brevo_otp_email(to_email, otp_code, purpose='org_signup', recipient_name=''):
    """
    Send a 6-digit verification code via Brevo Transactional Email API.
    Returns (success: bool, error_message: str | None).
    """
    api_key = (os.getenv('BREVO_API_KEY') or '').strip()
    sender_email = (os.getenv('BREVO_SENDER_EMAIL') or '').strip()
    sender_name = (os.getenv('BREVO_SENDER_NAME') or 'Attendify').strip()

    if not api_key or api_key == 'your_brevo_api_key_here' or not sender_email or sender_email == 'noreply@yourdomain.com':
        return False, 'Email service is not configured yet. Please set BREVO_API_KEY and BREVO_SENDER_EMAIL in .env.'

    subject, headline, lead_text = _purpose_copy(purpose)
    expiry_minutes = max(1, get_otp_expiry_seconds() // 60)
    greeting = f"Hi {html.escape(recipient_name.strip())}," if recipient_name and recipient_name.strip() else "Hello,"

    html_content = f"""
    <div style="font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#F5F7FB;padding:32px 16px;color:#0F172A;">
      <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border-radius:16px;border:1px solid #E2E8F0;overflow:hidden;">
        <div style="background:linear-gradient(135deg,#7167E8 0%,#6857DF 100%);padding:24px 28px;color:#FFFFFF;">
          <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;">Attendify</div>
          <div style="font-size:13px;opacity:0.9;margin-top:4px;">{html.escape(headline)}</div>
        </div>
        <div style="padding:28px;">
          <p style="margin:0 0 12px 0;font-size:15px;color:#1E293B;">{greeting}</p>
          <p style="margin:0 0 22px 0;font-size:14px;line-height:1.55;color:#475569;">{html.escape(lead_text)}</p>
          <div style="background:#F8FAFC;border:1px dashed #CBD5E1;border-radius:12px;padding:18px;text-align:center;margin-bottom:22px;">
            <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#64748B;margin-bottom:6px;">Verification Code</div>
            <div style="font-size:32px;font-weight:700;letter-spacing:0.22em;color:#4F46E5;font-family:'Courier New',monospace;">{html.escape(otp_code)}</div>
          </div>
          <p style="margin:0;font-size:12.5px;line-height:1.5;color:#64748B;">
            This code expires in <strong>{expiry_minutes} minutes</strong>. If you did not request this code, you can safely ignore this email.
          </p>
        </div>
      </div>
    </div>
    """

    payload = {
        'sender': {'name': sender_name, 'email': sender_email},
        'to': [{'email': to_email.strip(), 'name': (recipient_name or to_email).strip()}],
        'subject': subject,
        'htmlContent': html_content,
        'textContent': f"{greeting}\n\n{lead_text}\n\nYour verification code is: {otp_code}\nThis code expires in {expiry_minutes} minutes.",
    }

    req = urllib.request.Request(
        BREVO_API_URL,
        data=json.dumps(payload).encode('utf-8'),
        headers={
            'accept': 'application/json',
            'api-key': api_key,
            'content-type': 'application/json',
        },
        method='POST',
    )

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            status = getattr(resp, 'status', 200)
            if status in (200, 201, 202):
                return True, None
            return False, f'Brevo API returned unexpected status ({status}).'
    except urllib.error.HTTPError as exc:
        body = ''
        try:
            body = exc.read().decode('utf-8', errors='ignore')
        except Exception:
            pass
        logger.error("Brevo HTTP error %s: %s", exc.code, body)
        return False, 'Failed to send verification email via Brevo. Please verify your Brevo API key and sender email.'
    except Exception as exc:
        logger.error("Brevo email dispatch failed: %s", exc)
        return False, 'Network error while sending verification email. Please try again.'
