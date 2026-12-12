# Render initial setup

The startup gate exposes only a setup page and browser-local example data when STUDIO_SETUP_MODE=1 and no PostgreSQL connection is configured. It does not start the application, create accounts, or write records. /health returns 503 in setup mode. Never register real customers in the demo.

For operation, use the exact Supabase dashboard Connect > Session pooler hostname in STUDIO_DB_POOLER_HOST and the dedicated studio_app credential in STUDIO_DB_PASSWORD, with STUDIO_DB_PROJECT_REF and ADMIN_EMAIL/ADMIN_PASSWORD. Alternatively supply STUDIO_DATABASE_URL directly. Do not guess the pooler hostname; never put secret values in this repository. Once credentials are configured, render-start launches the HTTPS PostgreSQL application; a failed connection does not fall back to SQLite or the demo. Confirm /health and login before inviting customers.
