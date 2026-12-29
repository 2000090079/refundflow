// Fixed values for tests only. Tests use their own database, never DATABASE_URL.
process.env.TEST_DATABASE_URL ??= 'postgresql://refundflow:refundflow@localhost:5433/refundflow_test';
