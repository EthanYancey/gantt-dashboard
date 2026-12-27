export async function exchangeOidcForSts({ providerArn, roleArn, oidcToken, sessionName, durationSeconds = 3600, endpoint = "https://sts.aliyuncs.com/", fetchImpl = fetch }) {
  if (!/^acs:ram::\d+:oidc-provider\/[A-Za-z0-9_.-]+$/.test(providerArn ?? "")) throw new Error("invalid OIDC provider ARN");
  if (!/^acs:ram::\d+:role\/[A-Za-z0-9_.-]+$/.test(roleArn ?? "")) throw new Error("invalid RAM role ARN");
  if (!/^[A-Za-z0-9.@_-]{2,64}$/.test(sessionName ?? "")) throw new Error("invalid role session name");
  if (!Number.isInteger(durationSeconds) || durationSeconds < 900 || durationSeconds > 43200) throw new Error("invalid STS duration");
  if (typeof oidcToken !== "string" || oidcToken.split(".").length !== 3) throw new Error("invalid OIDC token");
  if (!endpoint.startsWith("https://sts.aliyuncs.com")) throw new Error("unexpected STS endpoint");
  const body = new URLSearchParams({ Action: "AssumeRoleWithOIDC", Version: "2015-04-01", Format: "JSON", Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), OIDCProviderArn: providerArn, RoleArn: roleArn, OIDCToken: oidcToken, RoleSessionName: sessionName, DurationSeconds: String(durationSeconds) });
  const response = await fetchImpl(endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body, redirect: "error" });
  if (!response.ok) {
    let detail = "";
    try {
      const failure = await response.json();
      if (typeof failure.Code === "string") detail = ` (${failure.Code}: ${typeof failure.Message === "string" ? failure.Message.slice(0, 240) : ""})`;
    } catch {}
    throw new Error(`STS AssumeRoleWithOIDC failed with HTTP ${response.status}${detail}`);
  }
  const json = await response.json();
  const credentials = json.Credentials;
  if (!credentials?.AccessKeyId?.startsWith("STS.") || !credentials.AccessKeySecret || !credentials.SecurityToken || !credentials.Expiration) throw new Error("STS response omitted temporary credentials");
  return Object.freeze({ accessKeyId: credentials.AccessKeyId, accessKeySecret: credentials.AccessKeySecret, securityToken: credentials.SecurityToken, expiration: credentials.Expiration, assumedRoleArn: json.AssumedRoleUser?.Arn });
}
