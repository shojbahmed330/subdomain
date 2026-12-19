// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { parseWorkerVersionId } from '../../../workers/router/src/release-log';

const VERSION_ID = '41a5a21b-0bc0-470f-be38-ff6e579c47bf';

describe('parseWorkerVersionId', () => {
  it('extracts the Current Version ID line printed by wrangler deploy', () => {
    const output = [
      'Uploaded subdomain-workers (1.23 sec)',
      `Current Version ID: ${VERSION_ID}`,
      'Deployed subdomain-workers triggers (0.45 sec)',
      '  *.livocal.tech/*',
      '',
    ].join('\n');

    expect(parseWorkerVersionId(output)).toBe(VERSION_ID);
  });

  it('extracts the Worker Version ID line printed by wrangler versions upload', () => {
    const output = `Uploaded subdomain-workers\nWorker Version ID: ${VERSION_ID}\n`;

    expect(parseWorkerVersionId(output)).toBe(VERSION_ID);
  });

  it('strips ANSI colour escapes around the label and version id', () => {
    const output = `\u001b[32mCurrent Version ID:\u001b[39m \u001b[32m${VERSION_ID}\u001b[39m\n`;

    expect(parseWorkerVersionId(output)).toBe(VERSION_ID);
  });

  it('returns the last valid id when both version lines are present', () => {
    const first = 'bf087419-db8e-46ea-b00d-67adc13e1e61';
    const output = [
      `Worker Version ID: ${first}`,
      'Deployed triggers',
      `Current Version ID: ${VERSION_ID}`,
    ].join('\r\n');

    expect(parseWorkerVersionId(output)).toBe(VERSION_ID);
  });

  it('ignores lines with an invalid version id', () => {
    const output = 'Current Version ID: not-a-version\nWorker Version ID: 1234\n';

    expect(parseWorkerVersionId(output)).toBeNull();
  });

  it('returns null when no version id line exists', () => {
    expect(parseWorkerVersionId('Deployed subdomain-workers triggers\n')).toBeNull();
  });

  it('does not match an unrelated Version ID line', () => {
    expect(parseWorkerVersionId(`Some Other Version ID: ${VERSION_ID}\n`)).toBeNull();
  });
});
