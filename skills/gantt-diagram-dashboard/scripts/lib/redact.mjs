export function redactSensitiveText(value, max = 500) {
  return String(value ?? '')
    .replace(/(--?(?:api[-_]?key|token|secret|password|authorization)(?:=|\s+))(?:"[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]')
    .replace(/\b[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)/g, 'ENV=[redacted]')
    .replace(/\b(?:sk-|ghp_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]{8,}\b/gi, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
