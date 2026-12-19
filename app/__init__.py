import os
import datetime
import logging
from dotenv import load_dotenv
from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

load_dotenv(os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '.env')))

from app.extensions import limiter
from app.api import api_bp
from app.api.auth import token_required
from app.utils.crypto_utils import get_flask_secret, get_jwt_secret
from app.utils.db_utils import init_db_schema

logger = logging.getLogger(__name__)

_DEFAULT_ALLOWED_ORIGINS = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://ams-saas.vercel.app',
]


def _get_allowed_origins():
    raw = (os.getenv('ALLOWED_ORIGINS') or '').strip()
    if raw:
        return [o.strip().rstrip('/') for o in raw.split(',') if o.strip()]
    return list(_DEFAULT_ALLOWED_ORIGINS)


def create_app():
    # Validate critical production secrets at startup
    get_jwt_secret()

    app = Flask(__name__)
    app.secret_key = get_flask_secret()
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)

    # Allow up to 64MB payloads to support 20-frame camera burst biometric capture
    app.config['MAX_CONTENT_LENGTH'] = 64 * 1024 * 1024

    allowed_origins = _get_allowed_origins()
    CORS(app, resources={r"/*": {
        "origins": allowed_origins,
        "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
        "allow_headers": ["Content-Type", "Authorization", "X-Requested-With", "Accept"],
        "supports_credentials": True
    }})

    limiter.init_app(app)

    def _apply_cors_if_allowed(response):
        origin = (request.headers.get('Origin') or '').rstrip('/')
        if origin and origin in allowed_origins:
            response.headers['Access-Control-Allow-Origin'] = origin
            response.headers['Access-Control-Allow-Credentials'] = 'true'
            response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS, PATCH'
            response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Requested-With, Accept'
            response.headers['Access-Control-Max-Age'] = '86400'
            response.headers['Vary'] = 'Origin'
        return response

    @app.after_request
    def set_security_and_cors_headers(response):
        _apply_cors_if_allowed(response)
        response.headers.setdefault('X-Content-Type-Options', 'nosniff')
        response.headers.setdefault('X-Frame-Options', 'DENY')
        return response

    @app.before_request
    def handle_options_preflight():
        if request.method == 'OPTIONS':
            return _apply_cors_if_allowed(app.make_default_options_response())

    @app.errorhandler(HTTPException)
    def handle_http_exception(e):
        resp = jsonify({'error': e.description or e.name})
        resp.status_code = e.code or 500
        return _apply_cors_if_allowed(resp)

    @app.errorhandler(Exception)
    def handle_unhandled_exception(e):
        app.logger.error(f"Unhandled Exception: {e}", exc_info=True)
        resp = jsonify({'error': 'An internal server error occurred. Please try again.'})
        resp.status_code = 500
        return _apply_cors_if_allowed(resp)

    init_db_schema()

    @app.route('/health', methods=['GET'])
    @app.route('/api/health', methods=['GET'])
    def health_check():
        from app.utils.face_utils import get_face_pipeline
        det, rec = get_face_pipeline()
        return jsonify({
            'status': 'healthy',
            'version': '2.5.0',
            'biometric_engine': 'OpenCV YuNet + SFace' if (det and rec) else 'Spatial Fallback',
            'models_loaded': bool(det and rec),
            'database': 'PostgreSQL' if os.environ.get('DATABASE_URL') else 'SQLite',
            'consensus_validation': True,
            'timestamp': datetime.datetime.now().isoformat()
        }), 200

    # Maintenance route strictly restricted to Super Admin
    @app.route('/api/admin/sanitize-biometrics', methods=['POST'])
    @token_required
    def trigger_sanitize_biometrics(current_user):
        if current_user.get('role') != 'super_admin':
            return jsonify({'error': 'Unauthorized: Super Admin privileges required.'}), 403
        from scripts.sanitize_database_vectors import sanitize_all_companies
        try:
            sanitize_all_companies()
            return jsonify({'success': True, 'message': 'Database biometrics sanitized and legacy vectors purged.'}), 200
        except Exception as e:
            logger.exception(f"Error sanitizing biometrics: {e}")
            return jsonify({'error': 'Failed to sanitize database biometrics.'}), 500

    app.register_blueprint(api_bp, url_prefix='/api')
    app.register_blueprint(api_bp, name='api_root_bp')

    return app
