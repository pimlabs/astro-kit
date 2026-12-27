import { expect, test } from 'bun:test';
import { PHONE_NUMBER, WEB_ADDRESS, orEmpty } from './field-rules';

test('WEB_ADDRESS needs a scheme and a host', () => {
  for (const ok of ['https://example.com', 'http://www.example.com/a?b=c', 'HTTPS://example.com/@name']) {
    expect(WEB_ADDRESS.test(ok)).toBe(true);
  }
  for (const bad of ['', 'example.com/acme', '@acme', 'https://', 'https://acme', 'mailto:a@example.com', 'https://example.com/a b']) {
    expect(WEB_ADDRESS.test(bad)).toBe(false);
  }
});

test('PHONE_NUMBER takes a printed number and no words', () => {
  for (const ok of ['+62 21 555 0100', '(+62) 21 555 0100', '(021) 555-0100', '021.555.0100', '112']) {
    expect(PHONE_NUMBER.test(ok)).toBe(true);
  }
  for (const bad of ['', 'call the office', '+', '()', '021 555 0100 ext. 4']) {
    expect(PHONE_NUMBER.test(bad)).toBe(false);
  }
});

test('orEmpty also takes the empty string, and nothing else new', () => {
  expect(orEmpty(PHONE_NUMBER).test('')).toBe(true);
  expect(orEmpty(PHONE_NUMBER).test('call')).toBe(false);
  expect(orEmpty(WEB_ADDRESS).test('https://example.com')).toBe(true);
});
