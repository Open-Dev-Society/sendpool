export type ParsedAddress = { email: string; name?: string };

export function parseAddress(input: string): ParsedAddress {
  const trimmed = input.trim();
  const match = trimmed.match(/^(.*)<([^>]+)>$/);
  if (!match) return { email: trimmed };
  const name = match[1]
    ?.trim()
    .replace(/^"(.*)"$/, "$1")
    .trim();
  const email = match[2]?.trim() ?? "";
  return name ? { email, name } : { email };
}

export function formatAddress(address: ParsedAddress): string {
  if (!address.name) return address.email;
  const needsQuotes = /[",<>]/.test(address.name);
  const name = needsQuotes
    ? `"${address.name.replaceAll('"', "")}"`
    : address.name;
  return `${name} <${address.email}>`;
}

export function localPart(email: string): string {
  const parsed = parseAddress(email).email;
  return (parsed.split("@")[0] ?? "").split("+")[0]?.toLowerCase() ?? "";
}

export function domainOf(email: string): string | undefined {
  const domain = parseAddress(email).email.split("@")[1]?.toLowerCase();
  return domain || undefined;
}
