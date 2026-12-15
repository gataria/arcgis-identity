// The real-portal check (#15): the package and the real SDK against a real
// portal, for the drift the SDK fake can't see. Run before every release: see
// README, "Real-portal check".
import { expect, test } from '@playwright/test';
import { expectStatus, signIn } from './portal.js';

test('signs in from no stored session and lands on `authenticated`', async ({ page }) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');
  await expect(page.getByTestId('has-token')).toHaveText('yes');
});
