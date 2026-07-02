import { UAParser } from 'ua-parser-js';

export function parseUserAgent(ua: string): { browser: string; os: string; device: string } {
  const parsed = UAParser(ua);
  return {
    browser: `${parsed.browser.name || 'Unknown'} ${parsed.browser.version || ''}`.trim(),
    os: `${parsed.os.name || 'Unknown'} ${parsed.os.version || ''}`.trim(),
    device: parsed.device.type || 'desktop',
  };
}

export function generateDsnPublic(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 32; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}
