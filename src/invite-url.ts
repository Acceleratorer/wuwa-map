export function consumeInviteCode(url: URL): string | undefined {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const fragmentCode = fragment.get("invite");
  const inviteCode = fragmentCode || url.searchParams.get("invite") || undefined;
  if (!inviteCode) {
    return undefined;
  }

  url.searchParams.delete("invite");
  if (fragmentCode) {
    fragment.delete("invite");
    url.hash = fragment.toString();
  }
  return inviteCode;
}
