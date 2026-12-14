import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      walk(path, out);
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(path);
    }
  }
  return out;
}

/**
 * One source of transcript requests.
 *
 * <p>A request that is sent from several places cannot keep "one in flight per
 * tab" honest: each sender records its own request id, and a rejected frame
 * triggers another request from a place that does not know a request is
 * already pending. Requests therefore originate in `transcriptSync` only; every
 * other module calls its helpers.</p>
 */
describe('transcript.request has a single sender', () => {
  it('is only sent from transcriptSync', () => {
    const senders = walk(SRC)
      .filter((path) => readFileSync(path, 'utf8').includes("'transcript.request'"))
      .map((path) => relative(SRC, path).replace(/\\/g, '/'))
      .sort();

    expect(senders).toEqual(['store/transcriptSync.ts']);
  });
});
