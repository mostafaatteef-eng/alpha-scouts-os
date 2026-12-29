import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    globals: false,
    restoreMocks: true,
    // 15 seconds, not the 5-second default. This is a tolerance for a slow box under parallel workers, not
    // cover for a slow test: the same files (counter-plurals, format's digit scan, preview, date-inputs) pass in
    // two or three seconds when they run alone, and fail at exactly 5000ms when four workers share the machine.
    // A test that genuinely needs more than fifteen seconds is a defect in the test and should be reported, not
    // given a longer timeout.
    testTimeout: 15000,
  },
});
