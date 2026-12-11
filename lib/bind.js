export function bindAddress(optIn) {
  if (optIn === undefined) return '127.0.0.1';
  const parts = optIn.split('.');
  const literal = parts.length === 4 && parts.every(part => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
  const [a, b] = parts.map(Number);
  const privateIPv4 = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  if (!literal || !privateIPv4) throw new Error('SPARK_BUOY_LAN_ADDRESS must be a literal RFC 1918 IPv4 address.');
  return optIn;
}
