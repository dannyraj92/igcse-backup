// Dummy credentials for disposable test databases, never real site accounts.
process.env.NODE_ENV = "test";
Object.assign(process.env, {
  STAGING_ADMIN_EMAIL: "owner@fixture.example.test",
  STAGING_ADMIN_PASSWORD: "TestOnlyOwner!2026",
  STAGING_CUSTOMER_EMAIL: "customer@fixture.example.test",
  STAGING_CUSTOMER_PASSWORD: "TestOnlyCustomer!2026",
  STAGING_ALLOW_TEST_ACTIVATION: "true",
  PUBLIC_BASE_URL: "",
  COOKIE_SECURE: "false",
});
for (const key of Object.keys(process.env)) {
  if (key.startsWith("GOOGLE_") || key.startsWith("STRIPE_") || key.startsWith("SMTP_") || key.startsWith("MAIL_") ||
      key.startsWith("TUTOR_APPLICATION_") || key.startsWith("MYSQL_") ||
      key.startsWith("BACKUP_") || key.startsWith("ADMIN_") ||
      ["DATABASE_DRIVER", "APP_DATA_DIR", "HOSTINGER_PRIVATE_DIRECTORY",
        "STAGING_DB_PATH", "STAGING_STORAGE_PATH"].includes(key)) {
    delete process.env[key];
  }
}
