export const config = {
  port: Number(process.env.PORT || 4173),
  databaseUrl: process.env.DATABASE_URL || 'postgres://cwd:change-this-password@localhost:5432/cwd_os',
  jwtSecret: process.env.JWT_SECRET || 'development-only-change-this-secret-now',
  cookieSecure: String(process.env.COOKIE_SECURE || 'false') === 'true',
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  uploadDir: process.env.UPLOAD_DIR || new URL('../uploads', import.meta.url).pathname,
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 20),
  backupDir: process.env.BACKUP_DIR || new URL('../backups', import.meta.url).pathname,
  adminEmail: process.env.INITIAL_ADMIN_EMAIL || 'admin@cwdengineering.co.uk',
  adminPassword: process.env.INITIAL_ADMIN_PASSWORD || 'ReplaceImmediately123!'
};
