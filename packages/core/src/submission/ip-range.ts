// Bộ phân loại địa chỉ IP thuần (IPv4, IPv6, IPv4-mapped IPv6) phục vụ chống SSRF (N08, QT8, T-057).
// Không import `node:net` để giữ `@ud-nexus/core` chạy thuần trên mọi môi trường.

export type IpAddressFamily = 4 | 6;

export type IpBlockReason =
  | "INVALID_IP"
  | "ZONE_ID"
  | "LOOPBACK"
  | "PRIVATE_NETWORK"
  | "LINK_LOCAL"
  | "CGNAT"
  | "UNSPECIFIED"
  | "MULTICAST"
  | "RESERVED"
  | "IPV4_MAPPED_BLOCKED"
  | "TRANSITION_MECHANISM"
  | "ULA"
  | "NON_GLOBAL_UNICAST";

export type IpClassification =
  | { readonly family: IpAddressFamily; readonly canonical: string; readonly allowed: true }
  | {
      readonly family: IpAddressFamily | null;
      readonly canonical: string | null;
      readonly allowed: false;
      readonly reason: IpBlockReason;
    };

const IPV4_PREFIX_MULTIPLIERS = [0x1000000, 0x10000, 0x100, 1] as const;

interface CidrV4Rule {
  readonly network: number;
  readonly mask: number;
  readonly reason: IpBlockReason;
}

function ipv4ToUint32(a: number, b: number, c: number, d: number): number {
  return (
    a * IPV4_PREFIX_MULTIPLIERS[0] +
    b * IPV4_PREFIX_MULTIPLIERS[1] +
    c * IPV4_PREFIX_MULTIPLIERS[2] +
    d
  );
}

function cidrV4(
  a: number,
  b: number,
  c: number,
  d: number,
  prefix: number,
  reason: IpBlockReason,
): CidrV4Rule {
  const network = ipv4ToUint32(a, b, c, d);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { network: (network & mask) >>> 0, mask, reason };
}

const IPV4_BLOCKED_RULES: readonly CidrV4Rule[] = [
  cidrV4(0, 0, 0, 0, 8, "UNSPECIFIED"), // "This network" 0.0.0.0/8
  cidrV4(10, 0, 0, 0, 8, "PRIVATE_NETWORK"), // RFC 1918
  cidrV4(100, 64, 0, 0, 10, "CGNAT"), // RFC 6598 Shared Address Space
  cidrV4(127, 0, 0, 0, 8, "LOOPBACK"), // RFC 1122 Loopback
  cidrV4(169, 254, 0, 0, 16, "LINK_LOCAL"), // RFC 3927 Link-local & cloud metadata 169.254.169.254
  cidrV4(172, 16, 0, 0, 12, "PRIVATE_NETWORK"), // RFC 1918
  cidrV4(192, 0, 0, 0, 24, "RESERVED"), // RFC 6890 IETF protocol assignments
  cidrV4(192, 0, 2, 0, 24, "RESERVED"), // TEST-NET-1 documentation
  cidrV4(192, 88, 99, 0, 24, "TRANSITION_MECHANISM"), // 6to4 relay anycast (deprecated)
  cidrV4(192, 168, 0, 0, 16, "PRIVATE_NETWORK"), // RFC 1918
  cidrV4(198, 18, 0, 0, 15, "RESERVED"), // Benchmarking
  cidrV4(198, 51, 100, 0, 24, "RESERVED"), // TEST-NET-2 documentation
  cidrV4(203, 0, 113, 0, 24, "RESERVED"), // TEST-NET-3 documentation
  cidrV4(224, 0, 0, 0, 4, "MULTICAST"), // 224.0.0.0 - 239.255.255.255
  cidrV4(240, 0, 0, 0, 4, "RESERVED"), // 240.0.0.0 - 255.255.255.255 (incl. broadcast)
];

function parseCanonicalIpv4(raw: string): readonly [number, number, number, number] | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    octets.push(num);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function classifyIpv4Octets(
  octets: readonly [number, number, number, number],
  canonical: string,
): IpClassification {
  const value = ipv4ToUint32(octets[0], octets[1], octets[2], octets[3]);
  for (const rule of IPV4_BLOCKED_RULES) {
    if ((value & rule.mask) >>> 0 === rule.network) {
      return { family: 4, canonical, allowed: false, reason: rule.reason };
    }
  }
  return { family: 4, canonical, allowed: true };
}

function parseIpv6Hextets(raw: string): readonly number[] | null {
  if (raw === "" || raw.includes("%")) return null;

  const doubleColonParts = raw.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegmentGroup = (group: string, allowTrailingIpv4: boolean): number[] | null => {
    if (group === "") return [];
    const tokens = group.split(":");
    const hextets: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]!;
      const isLast = i === tokens.length - 1;
      if (isLast && allowTrailingIpv4 && token.includes(".")) {
        const ipv4 = parseCanonicalIpv4(token);
        if (ipv4 === null) return null;
        hextets.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
      hextets.push(Number.parseInt(token, 16));
    }
    return hextets;
  };

  if (doubleColonParts.length === 1) {
    const all = parseSegmentGroup(doubleColonParts[0]!, true);
    return all !== null && all.length === 8 ? all : null;
  }

  const left = parseSegmentGroup(doubleColonParts[0]!, false);
  const right = parseSegmentGroup(doubleColonParts[1]!, true);
  if (left === null || right === null) return null;

  const zeroFillCount = 8 - (left.length + right.length);
  if (zeroFillCount < 1) return null;
  return [...left, ...Array<number>(zeroFillCount).fill(0), ...right];
}

function formatCanonicalIpv6(hextets: readonly number[]): string {
  return hextets.map((h) => h.toString(16).padStart(4, "0")).join(":");
}

function isIpv4MappedIpv6(hextets: readonly number[]): boolean {
  return (
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0xffff
  );
}

function classifyIpv6Hextets(hextets: readonly number[]): IpClassification {
  const canonical = formatCanonicalIpv6(hextets);
  const h0 = hextets[0]!;
  const h1 = hextets[1]!;

  // ::/128 (unspecified) và ::1/128 (loopback) cùng IPv4-compatible ::/96 lỗi thời.
  if (
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0
  ) {
    if (hextets[6] === 0 && hextets[7] === 0) {
      return { family: 6, canonical, allowed: false, reason: "UNSPECIFIED" };
    }
    if (hextets[6] === 0 && hextets[7] === 1) {
      return { family: 6, canonical, allowed: false, reason: "LOOPBACK" };
    }
    return { family: 6, canonical, allowed: false, reason: "TRANSITION_MECHANISM" };
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6): giải nén 32 bit cuối và áp lại toàn bộ quy tắc IPv4.
  if (isIpv4MappedIpv6(hextets)) {
    const mappedV4 = [
      (hextets[6]! >> 8) & 0xff,
      hextets[6]! & 0xff,
      (hextets[7]! >> 8) & 0xff,
      hextets[7]! & 0xff,
    ] as const;
    const v4Check = classifyIpv4Octets(mappedV4, mappedV4.join("."));
    if (!v4Check.allowed) {
      return { family: 6, canonical, allowed: false, reason: "IPV4_MAPPED_BLOCKED" };
    }
    return { family: 6, canonical, allowed: true };
  }

  // 64:ff9b::/96 và 64:ff9b:1::/48 (NAT64): có thể định tuyến tới IPv4 nội bộ.
  if (
    h0 === 0x0064 &&
    h1 === 0xff9b &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0
  ) {
    return { family: 6, canonical, allowed: false, reason: "TRANSITION_MECHANISM" };
  }
  if (h0 === 0x0064 && h1 === 0xff9b && hextets[2] === 0x0001) {
    return { family: 6, canonical, allowed: false, reason: "TRANSITION_MECHANISM" };
  }

  // 100::/64 (Discard-Only).
  if (h0 === 0x0100 && h1 === 0 && hextets[2] === 0 && hextets[3] === 0) {
    return { family: 6, canonical, allowed: false, reason: "RESERVED" };
  }

  // 2001::/32 (Teredo), 2001:2::/48 (Benchmarking), 2001:db8::/32 (Documentation), 2002::/16 (6to4).
  if (h0 === 0x2001 && h1 === 0x0000) {
    return { family: 6, canonical, allowed: false, reason: "TRANSITION_MECHANISM" };
  }
  if (h0 === 0x2001 && h1 === 0x0002 && hextets[2] === 0) {
    return { family: 6, canonical, allowed: false, reason: "RESERVED" };
  }
  if (h0 === 0x2001 && h1 === 0x0db8) {
    return { family: 6, canonical, allowed: false, reason: "RESERVED" };
  }
  if (h0 === 0x2002) {
    return { family: 6, canonical, allowed: false, reason: "TRANSITION_MECHANISM" };
  }

  // fc00::/7 (Unique Local Address: fc00:: - fdff::).
  if ((h0 & 0xfe00) === 0xfc00) {
    return { family: 6, canonical, allowed: false, reason: "ULA" };
  }

  // fe80::/10 (Link-Local).
  if ((h0 & 0xffc0) === 0xfe80) {
    return { family: 6, canonical, allowed: false, reason: "LINK_LOCAL" };
  }

  // ff00::/8 (Multicast).
  if ((h0 & 0xff00) === 0xff00) {
    return { family: 6, canonical, allowed: false, reason: "MULTICAST" };
  }

  // Chỉ cho phép Global Unicast IPv6 (2000::/3). Mọi dải ngoài 2000::/3 đều bị chặn.
  if ((h0 & 0xe000) !== 0x2000) {
    return { family: 6, canonical, allowed: false, reason: "NON_GLOBAL_UNICAST" };
  }

  return { family: 6, canonical, allowed: true };
}

/** Phân loại địa chỉ IPv4 hoặc IPv6 để quyết định có được phép kết nối ra ngoài hay không. */
export function classifyIpAddress(rawIp: string): IpClassification {
  const trimmed = rawIp.trim();
  const unwrapped =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;

  if (unwrapped === "") {
    return { family: null, canonical: null, allowed: false, reason: "INVALID_IP" };
  }
  if (unwrapped.includes("%")) {
    return { family: 6, canonical: null, allowed: false, reason: "ZONE_ID" };
  }

  const ipv4Octets = parseCanonicalIpv4(unwrapped);
  if (ipv4Octets !== null) {
    return classifyIpv4Octets(ipv4Octets, ipv4Octets.join("."));
  }

  const ipv6Hextets = parseIpv6Hextets(unwrapped);
  if (ipv6Hextets !== null) {
    return classifyIpv6Hextets(ipv6Hextets);
  }

  return { family: null, canonical: null, allowed: false, reason: "INVALID_IP" };
}

/** Trả `true` nếu địa chỉ IP là địa chỉ công cộng bị cấm hoặc không hợp lệ theo chính sách chống SSRF. */
export function isBlockedSsrfIp(rawIp: string): boolean {
  return !classifyIpAddress(rawIp).allowed;
}
