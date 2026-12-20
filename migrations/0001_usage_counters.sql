-- First-party anonymous aggregate usage counters for C' Lifts (app + landing).
-- Stores integer totals only: zero user/device IDs, zero IPs, zero cookies, zero workout data.
CREATE TABLE IF NOT EXISTS usage_counters (
  surface TEXT NOT NULL CHECK(surface IN ('app', 'landing')),
  period_type TEXT NOT NULL CHECK(period_type IN ('total', 'new_day', 'day', 'week', 'month', 'hour')),
  period_key TEXT NOT NULL,
  users INTEGER NOT NULL DEFAULT 0 CHECK(users >= 0),
  pwa_users INTEGER NOT NULL DEFAULT 0 CHECK(pwa_users >= 0),
  browser_users INTEGER NOT NULL DEFAULT 0 CHECK(browser_users >= 0),
  native_ios_users INTEGER NOT NULL DEFAULT 0 CHECK(native_ios_users >= 0),
  native_android_users INTEGER NOT NULL DEFAULT 0 CHECK(native_android_users >= 0),
  PRIMARY KEY (surface, period_type, period_key)
);
