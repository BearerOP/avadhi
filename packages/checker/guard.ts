import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// Which addresses may be reached on a user's behalf. Checks, previews and
// webhooks all run inside our own network, so an address someone typed in must
// never lead back into it. Everything that is not on the public internet is
// refused, by name and by what the name resolves to.

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}

const PRIVATE_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa"];

/** Development and tests check servers on this machine; nothing else may. */
export const privateAllowed = () => process.env.ALLOW_PRIVATE_TARGETS === "1" && process.env.NODE_ENV !== "production";

/** The eight 16-bit groups of an IPv6 address. */
function groups(address: string): number[] {
  // The URL parser writes every form, dotted tails included, in one way.
  const plain = new URL(`http://[${address.split("%")[0]}]/`).hostname.slice(1, -1);
  const [head = "", tail] = plain.split("::");
  const parse = (part: string) => (part ? part.split(":").map((group) => parseInt(group, 16)) : []);
  if (tail === undefined) return parse(head);
  const [a, b] = [parse(head), parse(tail)];
  return [...a, ...Array<number>(8 - a.length - b.length).fill(0), ...b];
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address.split("%")[0]!);
  if (family === 4) return blocked.check(address, "ipv4");
  if (family !== 6) return true;

  const g = groups(address);
  const v4 = (high: number, low: number) => isPrivateAddress([high >> 8, high & 255, low >> 8, low & 255].join("."));
  // Forms that carry an IPv4 address: mapped, NAT64 and 6to4.
  if (g.slice(0, 5).every((group) => group === 0) && g[5] === 0xffff) return v4(g[6]!, g[7]!);
  if (g[0] === 0x64 && g[1] === 0xff9b) return v4(g[6]!, g[7]!);
  if (g[0] === 0x2002) return v4(g[1]!, g[2]!);
  // Only 2000::/3 is public, without its documentation and Teredo ranges.
  if ((g[0]! & 0xe000) !== 0x2000) return true;
  return g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] === 0);
}

/** A host as URL.hostname gives it: a name, an IPv4 address or [IPv6]. */
export function isPrivateHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  const bare = name.startsWith("[") ? name.slice(1, -1) : name;
  if (isIP(bare)) return isPrivateAddress(bare);
  return name === "localhost" || !name.includes(".") || PRIVATE_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

export class PrivateTarget extends Error {
  code = "PRIVATE_ADDRESS";
  constructor() {
    super("The address leads to a private network");
  }
}

/**
 * The addresses of a host, IPv4 first, every one of them public. Connect to
 * what this returns and not to the name: asked again, a name can answer with
 * another address.
 */
export async function publicAddresses(host: string): Promise<{ address: string; family: number }[]> {
  if (!privateAllowed() && isPrivateHost(host)) throw new PrivateTarget();
  const bare = host.startsWith("[") ? host.slice(1, -1) : host;
  const found = isIP(bare) ? [{ address: bare, family: isIP(bare) }] : await lookup(bare, { all: true });
  if (!privateAllowed() && found.some((entry) => isPrivateAddress(entry.address))) throw new PrivateTarget();
  return found.sort((a, b) => a.family - b.family);
}
