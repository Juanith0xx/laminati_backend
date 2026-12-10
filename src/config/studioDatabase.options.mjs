// Pure configuration: no network, no fallback to the commercial database.
export function studioPoolOptions(env = process.env, readFile) {
  const raw = env.STUDIO_DATABASE_URL?.trim();
  if (!raw) throw new Error('Studio: falta STUDIO_DATABASE_URL');
  let url, user, password, database;
  try {
    url = new URL(raw);
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch { throw new Error('Studio: STUDIO_DATABASE_URL no válida'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.port || !database || !password || url.search || url.hash) {
    throw new Error('Studio: URL PostgreSQL debe incluir host, puerto, usuario, contraseña y base; sin parámetros ni fragmento');
  }
  if (database !== 'railway') throw new Error('Studio: la base de datos debe ser railway');
  if (user !== 'laminati_studio_reader') throw new Error('Studio: utilizar el usuario dedicado laminati_studio_reader');
  const mode = env.STUDIO_DB_SSL_MODE || 'verify-full';
  if (!['verify-full', 'verify-ca', 'require'].includes(mode)) throw new Error('Studio: modo TLS inválido');
  const caFile = env.STUDIO_DB_SSL_CA_FILE?.trim();
  if (mode === 'verify-ca' && !caFile) throw new Error('Studio: verify-ca requiere STUDIO_DB_SSL_CA_FILE');
  if (mode === 'require' && caFile) throw new Error('Studio: con CA utilizar verify-full o verify-ca');
  const ssl = { rejectUnauthorized: mode !== 'require' };
  if (caFile) {
    try { ssl.ca = readFile(caFile, 'utf8'); } catch { throw new Error('Studio: no se pudo leer el certificado CA'); }
  }
  if (mode === 'verify-ca') ssl.checkServerIdentity = () => undefined;
  return {
    host: url.hostname, port: Number(url.port), database, user, password, ssl,
    max: 3, connectionTimeoutMillis: 8000, idleTimeoutMillis: 30000,
    statement_timeout: 15000, application_name: 'laminati-studio-reader',
    options: '-c default_transaction_read_only=on -c idle_in_transaction_session_timeout=10000',
  };
}
