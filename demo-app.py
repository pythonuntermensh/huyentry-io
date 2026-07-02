#!/usr/bin/env python3
"""
huyentry-demo — Test app that generates random errors every 60 seconds.
Connects to Huyentry.io error monitoring.

DSN: https://wjc26f8j80dwuftkc4ojvc6wkil2n8uj@127.0.0.1:3000/api/ingest/wjc26f8j80dwuftkc4ojvc6wkil2n8uj
"""
import sys, os, time, random, logging, json

# ── Add the SDK to path ──
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "packages", "sdks", "python"))

import huyentry

# ── Initialize Huyentry ──
huyentry.init(
    dsn="http://wjc26f8j80dwuftkc4ojvc6wkil2n8uj@127.0.0.1:3000/api/ingest/wjc26f8j80dwuftkc4ojvc6wkil2n8uj",
    environment="development",
    release="demo-v1.0.0",
)

huyentry.set_user(id="demo-user-1", email="demo@huyentry.local")

# ── Setup regular logging ──
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("demo-app")

# ── Error pool ──
ERRORS = [
    (ValueError, "Invalid configuration value for 'max_connections': expected int, got str"),
    (KeyError, "Missing required key 'database_url' in config dict"),
    (ConnectionError, "Failed to connect to Redis at 127.0.0.1:6379 — connection refused"),
    (TimeoutError, "Request to /api/users timed out after 30 seconds"),
    (ZeroDivisionError, "Division by zero in calculate_ratio() — total_count was 0"),
    (TypeError, "Cannot read property 'items' of undefined"),
    (FileNotFoundError, "No such file or directory: '/etc/app/secrets.json'"),
    (PermissionError, "Permission denied writing to /var/log/app/error.log"),
    (RuntimeError, "Thread pool exhausted — all 50 workers busy"),
    (ImportError, "No module named 'pandas' — missing dependency"),
    (AttributeError, "NoneType object has no attribute 'process'"),
    (IndexError, "List index out of range in batch_process() — index 342, size 341"),
]

def normal_operation():
    """Simulate normal app operations with breadcrumbs."""
    logger.info("🔄 Processing batch #%d — %d items", random.randint(1, 1000), random.randint(10, 500))
    huyentry.add_breadcrumb("batch", f"Processed batch successfully", "info")
    
    time.sleep(random.uniform(1, 3))
    
    logger.info("💾 Saving to database...")
    huyentry.add_breadcrumb("db", "Database write completed", "info")
    
    time.sleep(random.uniform(0.5, 2))
    
    logger.info("📊 Updating metrics...")
    logger.info("✅ Health check passed")
    
    # Occasionally do some HTTP requests (breadcrumbs)
    if random.random() < 0.3:
        logger.info("🌐 GET /api/health → 200 OK")
        huyentry.add_breadcrumb("http", "GET /api/health → 200", "info")

def throw_random_error():
    """Throw and capture a random error from the pool."""
    error_class, message = random.choice(ERRORS)
    
    # Add warning breadcrumb before error
    if random.random() < 0.5:
        huyentry.add_breadcrumb("system", "Unusual latency detected in worker pool", "warning")
    
    logger.error("💥 Something went wrong!")
    
    try:
        raise error_class(message)
    except Exception as e:
        logger.error("❌ Captured error: %s: %s", type(e).__name__, str(e))
        # This sends the error to Huyentry
        huyentry.capture_exception(e, mechanism="demo")

def main():
    logger.info("=" * 60)
    logger.info("  Huyentry.io Demo Application")
    logger.info("  Throwing random errors every 60 seconds...")
    logger.info("=" * 60)
    
    # Add startup breadcrumb
    huyentry.add_breadcrumb("startup", "Application started successfully", "info")
    huyentry.set_tag("version", "demo-v1.0.0")
    huyentry.set_tag("host", os.uname().nodename)
    
    cycle = 0
    while True:
        cycle += 1
        logger.info("─" * 40)
        logger.info("Cycle #%d starting...", cycle)
        
        try:
            # Normal operations
            normal_operation()
            
            # Throw error (80% chance — like real life)
            if random.random() < 0.8:
                throw_random_error()
            else:
                logger.info("✨ No errors this cycle (lucky!)")
            
        except Exception as e:
            # Catch unexpected errors too
            logger.error("💀 Unexpected crash: %s", str(e))
            huyentry.capture_exception(e, mechanism="unexpected")
        
        logger.info("Cycle #%d complete. Sleeping 60s...", cycle)
        time.sleep(60)

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        logger.info("👋 Shutting down...")
        huyentry.add_breadcrumb("shutdown", "Graceful shutdown", "info")
