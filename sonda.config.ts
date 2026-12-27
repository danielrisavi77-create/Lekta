import { devices } from '@playwright/test';
import base from './playwright.config';
export default { ...base, retries: 0, fullyParallel: true, workers: 4, reporter: 'line', projects: [{ name: 'firefox', use: { ...devices['Desktop Firefox'], trace: 'off' }, testMatch: /sonda-space\.spec\.ts/ }] };
