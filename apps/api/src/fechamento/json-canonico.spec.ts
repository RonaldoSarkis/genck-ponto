import { describe, expect, it } from 'vitest';
import { hashDe, jsonCanonico } from './json-canonico';

describe('jsonCanonico', () => {
  it('mesma informação em ordem diferente gera o mesmo hash', () => {
    expect(jsonCanonico({ b: 1, a: [{ d: 2, c: null }] })).toBe('{"a":[{"c":null,"d":2}],"b":1}');
    expect(hashDe({ x: 1, y: 'á' })).toBe(hashDe({ y: 'á', x: 1 }));
    expect(hashDe({ x: 1 })).not.toBe(hashDe({ x: 2 }));
    expect(hashDe({ x: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});
