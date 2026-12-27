export async function requestGitHubOidcToken({ requestUrl, requestToken, audience, fetchImpl = fetch }) {
  if (!requestUrl || !requestToken || !audience) throw new Error("missing GitHub OIDC request configuration");
  let url;
  try { url = new URL(requestUrl); } catch { throw new Error("invalid GitHub OIDC request URL"); }
  if (url.protocol !== "https:") throw new Error("GitHub OIDC request URL must use HTTPS");
  url.searchParams.set("audience", audience);
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${requestToken}`, Accept: "application/json" }, redirect: "error" });
  if (!response.ok) throw new Error(`GitHub OIDC token request failed with HTTP ${response.status}`);
  const body = await response.json();
  if (typeof body.value !== "string" || body.value.split(".").length !== 3) throw new Error("GitHub OIDC response did not contain a JWT");
  return body.value;
}
