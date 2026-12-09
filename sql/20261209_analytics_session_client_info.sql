BEGIN;

ALTER TABLE analytics_sessions
  ADD COLUMN IF NOT EXISTS os_name VARCHAR(80),
  ADD COLUMN IF NOT EXISTS browser_name VARCHAR(80);

COMMENT ON COLUMN analytics_sessions.os_name IS
  'Sistema operativo o familia de dispositivo detectada en el navegador (Windows, macOS, Linux, iPhone, iPad, Android, Chrome OS).';

COMMENT ON COLUMN analytics_sessions.browser_name IS
  'Navegador detectado en el cliente (Chrome, Safari, Firefox, Edge, Opera, Samsung Internet).';

COMMIT;
