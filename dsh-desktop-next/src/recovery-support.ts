/** Enterprise support starts with local diagnostics; no public issue tracker or upload. */
export function recoverySupport(locale: 'zh' | 'en') {
  return {
    label: locale === 'zh' ? '查看诊断' : 'View diagnostics',
    hint: locale === 'zh'
      ? '如需协助，请联系团队管理员或运维人员，并提供完整报错及相关日志。分享前请检查并隐藏密钥、令牌等敏感信息。'
      : 'Contact your team administrator or IT support with the full error and relevant logs. Review and redact API keys, tokens and other sensitive information before sharing.',
  }
}
